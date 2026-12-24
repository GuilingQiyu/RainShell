mod archive;
mod fast_list;
mod path_utils;
mod transfer;

pub use archive::{download_packed, upload_packed};
pub use path_utils::normalize_clean_remote_path;
pub use transfer::{download_file, upload_file};

use crate::models::{RemoteFileEntry, SftpListResult};
use crate::ssh::session::{ActiveSshSession, SessionManager};
use anyhow::{anyhow, Context, Result};
use path_utils::{
    format_mode, is_remote_logical_error, join_remote_path, parse_ls_line, shell_escape,
    split_remote_parent_and_name,
};
use chrono::{DateTime, Utc};
use russh_sftp::client::SftpSession;
use std::sync::Arc;

pub(super) async fn open_sftp(manager: &SessionManager, session_id: &str) -> Result<SftpSession> {
    let session = manager.get(session_id).await?;
    let channel = session.handle.channel_open_session().await?;
    channel.request_subsystem(true, "sftp").await?;
    let sftp = SftpSession::new(channel.into_stream())
        .await
        .context("无法初始化 SFTP 子系统")?;
    Ok(sftp)
}

/// Returns the long-lived SFTP browsing session for this SSH session, creating it on first use.
/// Reusing one session removes the per-click channel open + subsystem spawn + INIT/limits handshakes.
pub async fn get_or_init_browse_sftp(session: &Arc<ActiveSshSession>) -> Result<Arc<SftpSession>> {
    {
        let guard = session.browse_sftp.lock().await;
        if let Some(existing) = guard.as_ref() {
            return Ok(existing.clone());
        }
    }
    let channel = session.handle.channel_open_session().await?;
    channel.request_subsystem(true, "sftp").await?;
    let sftp = Arc::new(
        SftpSession::new(channel.into_stream())
            .await
            .context("无法初始化 SFTP 子系统")?,
    );
    if session.home_dir.lock().await.is_none() {
        if let Ok(home) = sftp.canonicalize(".").await {
            if !home.is_empty() {
                *session.home_dir.lock().await = Some(home.clone());
                let mut cwd = session.sftp_cwd.lock().await;
                if cwd.is_none() {
                    *cwd = Some(home);
                }
            }
        }
    }
    let mut guard = session.browse_sftp.lock().await;
    *guard = Some(sftp.clone());
    Ok(sftp)
}

pub async fn warm_up_browse_sftp(session: &Arc<ActiveSshSession>) -> Result<()> {
    get_or_init_browse_sftp(session).await.map(|_| ())
}

/// Normalizes already-canonical absolute paths locally so no `REALPATH` round-trip is needed.
/// Returns `None` when the path still needs server-side resolution (relative, `.`/`..`, unknown `~`).

async fn list_via_sftp(
    sftp: &SftpSession,
    target_path: &str,
    home_dir: Option<&str>,
    resolve_symlink: bool,
) -> std::result::Result<(String, Vec<RemoteFileEntry>), russh_sftp::client::error::Error> {
    let resolved = if !resolve_symlink {
        match normalize_clean_remote_path(target_path, home_dir) {
            Some(clean) => clean,
            None => sftp
                .canonicalize(target_path)
                .await
                .unwrap_or_else(|_| target_path.to_string()),
        }
    } else {
        sftp.canonicalize(target_path)
            .await
            .unwrap_or_else(|_| target_path.to_string())
    };

    let dir = sftp.read_dir(&resolved).await?;
    let mut entries = Vec::new();
    for entry in dir {
        let name = entry.file_name();
        if name == "." || name == ".." {
            continue;
        }
        let meta = entry.metadata();
        let is_dir = meta.is_dir();
        let is_symlink = meta.is_symlink();
        let size = meta.size.unwrap_or(0);
        let perm = format_mode(meta.permissions.unwrap_or(0), is_dir, is_symlink);
        let modified_at = meta
            .mtime
            .and_then(|t| DateTime::<Utc>::from_timestamp(t as i64, 0))
            .map(|dt| dt.format("%Y/%m/%d %H:%M").to_string())
            .unwrap_or_else(|| "-".into());
        let full_path = join_remote_path(&resolved, &name);

        entries.push(RemoteFileEntry {
            name,
            path: full_path,
            is_dir,
            is_symlink,
            size,
            modified_at,
            permissions: perm,
            owner: meta.uid.map(|u| u.to_string()).unwrap_or_else(|| "0".into()),
            group: meta.gid.map(|g| g.to_string()).unwrap_or_else(|| "0".into()),
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok((resolved, entries))
}

/// Lists a remote directory using the persistent SFTP session (auto-reconnect once on channel
/// failure) and falls back to SSH `ls` when the SFTP subsystem is unavailable.
pub async fn list_directory(
    manager: &SessionManager,
    session_id: &str,
    requested_path: Option<String>,
    resolve_symlink: bool,
) -> Result<SftpListResult> {
    let session = manager.get(session_id).await?;
    let remembered_cwd = session.sftp_cwd.lock().await.clone();
    let home_snapshot = session.home_dir.lock().await.clone();

    // Fast path: 1-RTT POSIX directory listing via pooled persistent probe shell.
    if !session.probe_pool.is_unsupported() {
        let script = fast_list::build_fast_list_script(
            requested_path.as_deref(),
            remembered_cwd.as_deref(),
            home_snapshot.as_deref(),
            resolve_symlink,
        );
        if let Some(Ok((raw, _rc))) = session
            .probe_pool
            .exec(&session.handle, &script, std::time::Duration::from_secs(15))
            .await
        {
            match fast_list::parse_fast_list_output(&raw) {
                fast_list::FastListOutcome::Success { cwd, entries } => {
                    if home_snapshot.is_none()
                        && requested_path
                            .as_deref()
                            .map(str::trim)
                            .unwrap_or("")
                            .is_empty()
                    {
                        *session.home_dir.lock().await = Some(cwd.clone());
                    }
                    *session.sftp_cwd.lock().await = Some(cwd.clone());
                    return Ok(SftpListResult {
                        cwd,
                        entries,
                        fallback_mode: false,
                        warning: None,
                    });
                }
                fast_list::FastListOutcome::LogicalError(msg) => {
                    return Err(anyhow!(msg));
                }
                fast_list::FastListOutcome::Unsupported => {
                    // Fall through to standard SFTP
                }
            }
        }
    }

    let sftp_attempt: Result<(String, Vec<RemoteFileEntry>)> = async {
        let mut last_err: Option<anyhow::Error> = None;
        for attempt in 0..2 {
            let sftp = get_or_init_browse_sftp(&session).await?;
            let home = session.home_dir.lock().await.clone();
            let target_path = match requested_path
                .as_deref()
                .map(str::trim)
                .filter(|p| !p.is_empty())
            {
                Some(p) => p.to_string(),
                None => match remembered_cwd.clone() {
                    Some(prev) if !prev.is_empty() => prev,
                    _ => home.clone().unwrap_or_else(|| "/".to_string()),
                },
            };
            match list_via_sftp(&sftp, &target_path, home.as_deref(), resolve_symlink).await {
                Ok(ok) => return Ok(ok),
                Err(e) => {
                    if is_remote_logical_error(&e) {
                        return Err(anyhow!("读取目录失败: {target_path} ({e})"));
                    }
                    // Channel likely died; drop cached session and retry once
                    *session.browse_sftp.lock().await = None;
                    last_err = Some(anyhow!("读取目录失败: {target_path} ({e})"));
                    if attempt == 1 {
                        break;
                    }
                }
            }
        }
        Err(last_err.unwrap_or_else(|| anyhow!("SFTP 读取失败")))
    }
    .await;

    match sftp_attempt {
        Ok((resolved, entries)) => {
            *session.sftp_cwd.lock().await = Some(resolved.clone());
            Ok(SftpListResult {
                cwd: resolved,
                entries,
                fallback_mode: false,
                warning: None,
            })
        }
        Err(sftp_err) => {
            let sftp_unavailable = session.browse_sftp.lock().await.is_none();
            if !sftp_unavailable {
                // SFTP is healthy but the directory itself failed (permission / missing)
                return Err(sftp_err);
            }
            let target = requested_path
                .as_deref()
                .map(str::trim)
                .filter(|p| !p.is_empty())
                .map(str::to_string)
                .or(remembered_cwd)
                .unwrap_or_else(|| "~".into());

            let cmd = format!(
                "cd {} 2>/dev/null && pwd && ls -la --time-style=long-iso 2>/dev/null || (cd / && pwd && ls -la)",
                shell_escape(&target)
            );
            let out = manager.exec_command(session_id, &cmd).await?;
            let mut lines = out.lines();
            let resolved = lines.next().unwrap_or("/").trim().to_string();
            let mut entries = Vec::new();
            for line in lines {
                if let Some(entry) = parse_ls_line(line, &resolved) {
                    entries.push(entry);
                }
            }
            entries.sort_by(|a, b| {
                b.is_dir
                    .cmp(&a.is_dir)
                    .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            });
            *session.sftp_cwd.lock().await = Some(resolved.clone());

            Ok(SftpListResult {
                cwd: resolved,
                entries,
                fallback_mode: true,
                warning: Some(format!(
                    "SFTP 子系统不可用 ({sftp_err})，已自动切换至 SSH Exec 兼容模式"
                )),
            })
        }
    }
}


pub async fn remote_file_action(
    manager: &SessionManager,
    session_id: &str,
    action: &str,
    path: &str,
    arg: Option<&str>,
) -> Result<()> {
    // Fast path for mkdir / rename using the persistent browse SFTP session ONLY if already warm;
    // when the pooled POSIX probe shell is active, skip cold-starting SFTP for single-shot actions.
    if matches!(action, "mkdir" | "rename") {
        if let Ok(session) = manager.get(session_id).await {
            if session.probe_pool.is_unsupported() {
                if let Ok(sftp) = get_or_init_browse_sftp(&session).await {
                    let fast_ok = match action {
                        "mkdir" => sftp.create_dir(path).await.is_ok(),
                        "rename" => {
                            if let Some(target) = arg {
                                sftp.rename(path, target).await.is_ok()
                            } else {
                                false
                            }
                        }
                        _ => false,
                    };
                    if fast_ok {
                        return Ok(());
                    }
                }
            }
        }
    }

    let cmd = match action {
        "mkdir" => format!("mkdir -p -- {}", shell_escape(path)),
        "touch" => format!("touch -- {}", shell_escape(path)),
        "delete" => format!("rm -rf -- {}", shell_escape(path)),
        "rename" => {
            let target = arg.ok_or_else(|| anyhow!("缺少目标名称"))?;
            format!("mv -- {} {}", shell_escape(path), shell_escape(target))
        }
        "chmod" => {
            let mode = arg.ok_or_else(|| anyhow!("缺少权限值"))?;
            format!("chmod {} -- {}", shell_escape(mode), shell_escape(path))
        }
        "tar" => {
            let (parent_dir, base_name) = split_remote_parent_and_name(path)
                .ok_or_else(|| anyhow!("无法打包根目录或空路径"))?;
            let archive = format!("{}.tar.gz", path.trim_end_matches('/'));
            format!(
                "tar -czf {} -C {} -- {}",
                shell_escape(&archive),
                shell_escape(&parent_dir),
                shell_escape(&base_name)
            )
        }
        _ => return Err(anyhow!("不支持的文件操作: {action}")),
    };
    manager.exec_command(session_id, &cmd).await?;
    Ok(())
}

