use crate::models::{RemoteFileEntry, SftpListResult, TransferEvent};
use crate::ssh::session::{ActiveSshSession, SessionManager};
use anyhow::{anyhow, Context, Result};
use chrono::{DateTime, Utc};
use flate2::write::GzEncoder;
use flate2::Compression;
use russh::ChannelMsg;
use russh_sftp::client::SftpSession;
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use uuid::Uuid;

async fn open_sftp(manager: &SessionManager, session_id: &str) -> Result<SftpSession> {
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
pub fn normalize_clean_remote_path(raw: &str, home_dir: Option<&str>) -> Option<String> {
    let raw = raw.trim();
    let expanded: String = if raw == "~" {
        home_dir?.to_string()
    } else if let Some(rest) = raw.strip_prefix("~/") {
        format!("{}/{}", home_dir?.trim_end_matches('/'), rest)
    } else {
        raw.to_string()
    };
    if !expanded.starts_with('/') {
        return None;
    }
    let mut parts: Vec<&str> = Vec::new();
    for seg in expanded.split('/') {
        match seg {
            "" => {}
            "." | ".." => return None,
            s => parts.push(s),
        }
    }
    if parts.is_empty() {
        Some("/".to_string())
    } else {
        Some(format!("/{}", parts.join("/")))
    }
}

fn is_remote_logical_error(err: &russh_sftp::client::error::Error) -> bool {
    use russh_sftp::client::error::Error;
    use russh_sftp::protocol::StatusCode;
    match err {
        Error::Status(st) => matches!(
            st.status_code,
            StatusCode::NoSuchFile | StatusCode::PermissionDenied | StatusCode::Failure
        ),
        _ => false,
    }
}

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

pub async fn upload_file(
    app: AppHandle,
    manager: &SessionManager,
    session_id: &str,
    local_path: &str,
    remote_dir: &str,
) -> Result<TransferEvent> {
    let expanded_local = crate::storage::expand_tilde(local_path);
    let local = expanded_local.as_path();
    let local_path_str = expanded_local.to_string_lossy().to_string();
    let file_name = local
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| anyhow!("无效的本地文件名"))?
        .to_string();
    let meta = tokio::fs::metadata(local).await?;
    if meta.is_dir() {
        return upload_directory_recursive(
            app,
            manager,
            session_id,
            local,
            &local_path_str,
            &file_name,
            remote_dir,
        )
        .await;
    }

    let total_bytes = meta.len();
    let remote_path = join_remote_path(remote_dir, &file_name);
    let transfer_id = Uuid::new_v4().to_string();

    let sftp = open_sftp(manager, session_id).await?;
    let mut src = File::open(local).await?;
    let mut dst = sftp.create(&remote_path).await?;

    let mut buf = vec![0u8; 256 * 1024];
    let mut transferred: u64 = 0;
    let started = Instant::now();
    let mut last_emit = Instant::now();

    loop {
        let n = src.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        dst.write_all(&buf[..n]).await?;
        transferred += n as u64;

        if last_emit.elapsed().as_millis() >= 120 || transferred == total_bytes {
            let elapsed = started.elapsed().as_secs_f64().max(0.001);
            let evt = TransferEvent {
                id: transfer_id.clone(),
                session_id: session_id.to_string(),
                direction: "upload".into(),
                file_name: file_name.clone(),
                local_path: local_path_str.clone(),
                remote_path: remote_path.clone(),
                transferred_bytes: transferred,
                total_bytes,
                speed_bps: transferred as f64 / elapsed,
                status: "running".into(),
                error: None,
            };
            let _ = app.emit("sftp-transfer-progress", &evt);
            last_emit = Instant::now();
        }
    }
    dst.flush().await?;

    let elapsed = started.elapsed().as_secs_f64().max(0.001);
    let done = TransferEvent {
        id: transfer_id,
        session_id: session_id.to_string(),
        direction: "upload".into(),
        file_name,
        local_path: local_path_str,
        remote_path,
        transferred_bytes: total_bytes,
        total_bytes,
        speed_bps: total_bytes as f64 / elapsed,
        status: "completed".into(),
        error: None,
    };
    let _ = app.emit("sftp-transfer-progress", &done);
    Ok(done)
}

async fn upload_directory_recursive(
    app: AppHandle,
    manager: &SessionManager,
    session_id: &str,
    local_root: &Path,
    local_root_str: &str,
    folder_name: &str,
    remote_dir: &str,
) -> Result<TransferEvent> {
    let remote_root = join_remote_path(remote_dir, folder_name);
    let transfer_id = Uuid::new_v4().to_string();

    // Walk local directory tree
    let mut dirs_to_create: Vec<String> = vec![remote_root.clone()];
    let mut files_to_upload: Vec<(PathBuf, String, u64)> = Vec::new();
    let mut queue: VecDeque<(PathBuf, String)> = VecDeque::new();
    queue.push_back((local_root.to_path_buf(), remote_root.clone()));

    while let Some((cur_local, cur_remote)) = queue.pop_front() {
        let mut rd = tokio::fs::read_dir(&cur_local).await?;
        while let Some(entry) = rd.next_entry().await? {
            let file_type = entry.file_type().await?;
            if file_type.is_symlink() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            let entry_local = entry.path();
            let entry_remote = join_remote_path(&cur_remote, &name);
            if file_type.is_dir() {
                dirs_to_create.push(entry_remote.clone());
                queue.push_back((entry_local, entry_remote));
            } else if file_type.is_file() {
                let sz = entry.metadata().await?.len();
                files_to_upload.push((entry_local, entry_remote, sz));
            }
        }
    }

    let total_bytes: u64 = files_to_upload.iter().map(|(_, _, sz)| *sz).sum();
    let total_files = files_to_upload.len();
    let sftp = open_sftp(manager, session_id).await?;

    for dir in &dirs_to_create {
        if !sftp.try_exists(dir).await.unwrap_or(false) {
            sftp.create_dir(dir)
                .await
                .with_context(|| format!("创建远端目录失败: {dir}"))?;
        }
    }

    let mut transferred: u64 = 0;
    let started = Instant::now();
    let mut last_emit = Instant::now();
    let mut buf = vec![0u8; 256 * 1024];

    for (idx, (src_path, dst_path, _)) in files_to_upload.iter().enumerate() {
        let mut src = File::open(src_path).await?;
        let mut dst = sftp.create(dst_path).await?;
        loop {
            let n = src.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            dst.write_all(&buf[..n]).await?;
            transferred += n as u64;
            if last_emit.elapsed().as_millis() >= 120 {
                let elapsed = started.elapsed().as_secs_f64().max(0.001);
                let evt = TransferEvent {
                    id: transfer_id.clone(),
                    session_id: session_id.to_string(),
                    direction: "upload".into(),
                    file_name: format!("{folder_name}/ ({}/{total_files})", idx + 1),
                    local_path: local_root_str.to_string(),
                    remote_path: remote_root.clone(),
                    transferred_bytes: transferred,
                    total_bytes: total_bytes.max(transferred),
                    speed_bps: transferred as f64 / elapsed,
                    status: "running".into(),
                    error: None,
                };
                let _ = app.emit("sftp-transfer-progress", &evt);
                last_emit = Instant::now();
            }
        }
        dst.flush().await?;
    }

    let elapsed = started.elapsed().as_secs_f64().max(0.001);
    let done = TransferEvent {
        id: transfer_id,
        session_id: session_id.to_string(),
        direction: "upload".into(),
        file_name: format!("{folder_name}/ ({total_files} 个文件)"),
        local_path: local_root_str.to_string(),
        remote_path: remote_root,
        transferred_bytes: total_bytes,
        total_bytes,
        speed_bps: total_bytes as f64 / elapsed,
        status: "completed".into(),
        error: None,
    };
    let _ = app.emit("sftp-transfer-progress", &done);
    Ok(done)
}

pub async fn download_file(
    app: AppHandle,
    manager: &SessionManager,
    session_id: &str,
    remote_path: &str,
    local_dir: &str,
) -> Result<TransferEvent> {
    let file_name = Path::new(remote_path)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| anyhow!("无效的远程文件路径"))?
        .to_string();

    let expanded_dir = crate::storage::expand_tilde(local_dir);
    tokio::fs::create_dir_all(&expanded_dir).await?;
    let local_path = expanded_dir
        .join(&file_name)
        .to_string_lossy()
        .to_string();

    let sftp = open_sftp(manager, session_id).await?;
    let meta = sftp.metadata(remote_path).await?;
    if meta.is_dir() {
        return download_directory_recursive(
            app,
            session_id,
            &sftp,
            remote_path,
            &expanded_dir.join(&file_name),
            &file_name,
        )
        .await;
    }

    let transfer_id = Uuid::new_v4().to_string();
    let total_bytes = meta.size.unwrap_or(0);
    let mut src = sftp.open(remote_path).await?;
    let mut dst = File::create(&local_path).await?;

    let mut buf = vec![0u8; 256 * 1024];
    let mut transferred: u64 = 0;
    let started = Instant::now();
    let mut last_emit = Instant::now();

    loop {
        let n = src.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        dst.write_all(&buf[..n]).await?;
        transferred += n as u64;

        if last_emit.elapsed().as_millis() >= 120 || transferred == total_bytes {
            let elapsed = started.elapsed().as_secs_f64().max(0.001);
            let evt = TransferEvent {
                id: transfer_id.clone(),
                session_id: session_id.to_string(),
                direction: "download".into(),
                file_name: file_name.clone(),
                local_path: local_path.clone(),
                remote_path: remote_path.to_string(),
                transferred_bytes: transferred,
                total_bytes,
                speed_bps: transferred as f64 / elapsed,
                status: "running".into(),
                error: None,
            };
            let _ = app.emit("sftp-transfer-progress", &evt);
            last_emit = Instant::now();
        }
    }
    dst.flush().await?;

    let elapsed = started.elapsed().as_secs_f64().max(0.001);
    let done = TransferEvent {
        id: transfer_id,
        session_id: session_id.to_string(),
        direction: "download".into(),
        file_name,
        local_path,
        remote_path: remote_path.to_string(),
        transferred_bytes: transferred,
        total_bytes: total_bytes.max(transferred),
        speed_bps: transferred as f64 / elapsed,
        status: "completed".into(),
        error: None,
    };
    let _ = app.emit("sftp-transfer-progress", &done);
    Ok(done)
}

async fn download_directory_recursive(
    app: AppHandle,
    session_id: &str,
    sftp: &SftpSession,
    remote_root: &str,
    local_root: &Path,
    folder_name: &str,
) -> Result<TransferEvent> {
    let transfer_id = Uuid::new_v4().to_string();
    tokio::fs::create_dir_all(local_root).await?;

    let mut files_to_download: Vec<(String, PathBuf, u64)> = Vec::new();
    let mut queue: VecDeque<(String, PathBuf)> = VecDeque::new();
    queue.push_back((remote_root.to_string(), local_root.to_path_buf()));

    while let Some((cur_remote, cur_local)) = queue.pop_front() {
        let dir_entries = sftp.read_dir(&cur_remote).await?;
        for entry in dir_entries {
            let name = entry.file_name();
            if name == "." || name == ".." {
                continue;
            }
            let meta = entry.metadata();
            if meta.is_symlink() {
                continue;
            }
            let r_path = join_remote_path(&cur_remote, &name);
            let l_path = cur_local.join(&name);
            if meta.is_dir() {
                tokio::fs::create_dir_all(&l_path).await?;
                queue.push_back((r_path, l_path));
            } else {
                files_to_download.push((r_path, l_path, meta.size.unwrap_or(0)));
            }
        }
    }

    let total_bytes: u64 = files_to_download.iter().map(|(_, _, sz)| *sz).sum();
    let total_files = files_to_download.len();
    let mut transferred: u64 = 0;
    let started = Instant::now();
    let mut last_emit = Instant::now();
    let mut buf = vec![0u8; 256 * 1024];

    for (idx, (r_path, l_path, _)) in files_to_download.iter().enumerate() {
        let mut src = sftp.open(r_path).await?;
        let mut dst = File::create(l_path).await?;
        loop {
            let n = src.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            dst.write_all(&buf[..n]).await?;
            transferred += n as u64;
            if last_emit.elapsed().as_millis() >= 120 {
                let elapsed = started.elapsed().as_secs_f64().max(0.001);
                let evt = TransferEvent {
                    id: transfer_id.clone(),
                    session_id: session_id.to_string(),
                    direction: "download".into(),
                    file_name: format!("{folder_name}/ ({}/{total_files})", idx + 1),
                    local_path: local_root.to_string_lossy().to_string(),
                    remote_path: remote_root.to_string(),
                    transferred_bytes: transferred,
                    total_bytes: total_bytes.max(transferred),
                    speed_bps: transferred as f64 / elapsed,
                    status: "running".into(),
                    error: None,
                };
                let _ = app.emit("sftp-transfer-progress", &evt);
                last_emit = Instant::now();
            }
        }
        dst.flush().await?;
    }

    let elapsed = started.elapsed().as_secs_f64().max(0.001);
    let done = TransferEvent {
        id: transfer_id,
        session_id: session_id.to_string(),
        direction: "download".into(),
        file_name: format!("{folder_name}/ ({total_files} 个文件)"),
        local_path: local_root.to_string_lossy().to_string(),
        remote_path: remote_root.to_string(),
        transferred_bytes: transferred,
        total_bytes: total_bytes.max(transferred),
        speed_bps: transferred as f64 / elapsed,
        status: "completed".into(),
        error: None,
    };
    let _ = app.emit("sftp-transfer-progress", &done);
    Ok(done)
}

fn pack_local_to_tar_gz(src_path: &Path, entry_name: &str, archive_path: &Path) -> Result<()> {
    let out_file = std::fs::File::create(archive_path)?;
    let enc = GzEncoder::new(out_file, Compression::default());
    let mut tar = tar::Builder::new(enc);
    tar.follow_symlinks(false);
    if src_path.is_dir() {
        tar.append_dir_all(entry_name, src_path)?;
    } else {
        tar.append_path_with_name(src_path, entry_name)?;
    }
    let enc = tar.into_inner()?;
    enc.finish()?;
    Ok(())
}

/// Packs a local file or folder into a temporary `.tar.gz`, streams it via SFTP,
/// and optionally extracts it on the remote host before cleaning up.
pub async fn upload_packed(
    app: AppHandle,
    manager: &SessionManager,
    session_id: &str,
    local_path: &str,
    remote_dir: &str,
    auto_extract: bool,
) -> Result<TransferEvent> {
    let expanded_local = crate::storage::expand_tilde(local_path);
    let src_name = expanded_local
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| anyhow!("无效的本地路径"))?
        .to_string();
    let archive_name = format!("{src_name}.tar.gz");
    let temp_archive = std::env::temp_dir().join(format!("rainshell-up-{}.tar.gz", Uuid::new_v4()));

    let src_clone = expanded_local.clone();
    let name_clone = src_name.clone();
    let temp_clone = temp_archive.clone();
    tokio::task::spawn_blocking(move || pack_local_to_tar_gz(&src_clone, &name_clone, &temp_clone))
        .await??;

    let remote_archive = join_remote_path(remote_dir, &archive_name);
    let transfer_id = Uuid::new_v4().to_string();
    let total_bytes = tokio::fs::metadata(&temp_archive).await?.len();

    let upload_res: Result<TransferEvent> = async {
        let sftp = open_sftp(manager, session_id).await?;
        let mut src = File::open(&temp_archive).await?;
        let mut dst = sftp.create(&remote_archive).await?;

        let mut buf = vec![0u8; 256 * 1024];
        let mut transferred: u64 = 0;
        let started = Instant::now();
        let mut last_emit = Instant::now();

        loop {
            let n = src.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            dst.write_all(&buf[..n]).await?;
            transferred += n as u64;
            if last_emit.elapsed().as_millis() >= 120 || transferred == total_bytes {
                let elapsed = started.elapsed().as_secs_f64().max(0.001);
                let evt = TransferEvent {
                    id: transfer_id.clone(),
                    session_id: session_id.to_string(),
                    direction: "upload".into(),
                    file_name: format!("{archive_name} (打包)"),
                    local_path: expanded_local.to_string_lossy().to_string(),
                    remote_path: remote_archive.clone(),
                    transferred_bytes: transferred,
                    total_bytes,
                    speed_bps: transferred as f64 / elapsed,
                    status: "running".into(),
                    error: None,
                };
                let _ = app.emit("sftp-transfer-progress", &evt);
                last_emit = Instant::now();
            }
        }
        dst.flush().await?;

        if auto_extract {
            let extract_cmd = format!(
                "tar -xzf {} -C {} && rm -f {}",
                shell_escape(&remote_archive),
                shell_escape(remote_dir),
                shell_escape(&remote_archive)
            );
            manager.exec_command(session_id, &extract_cmd).await?;
        }

        let elapsed = started.elapsed().as_secs_f64().max(0.001);
        let done = TransferEvent {
            id: transfer_id,
            session_id: session_id.to_string(),
            direction: "upload".into(),
            file_name: if auto_extract {
                format!("{src_name} (打包上传并解压)")
            } else {
                archive_name
            },
            local_path: expanded_local.to_string_lossy().to_string(),
            remote_path: if auto_extract {
                join_remote_path(remote_dir, &src_name)
            } else {
                remote_archive
            },
            transferred_bytes: total_bytes,
            total_bytes,
            speed_bps: total_bytes as f64 / elapsed,
            status: "completed".into(),
            error: None,
        };
        let _ = app.emit("sftp-transfer-progress", &done);
        Ok(done)
    }
    .await;

    let _ = tokio::fs::remove_file(&temp_archive).await;
    upload_res
}

/// Streams `tar -czf -` directly over an SSH Exec channel into a local `.tar.gz` file
/// without writing any temporary archive on the remote host.
pub async fn download_packed(
    app: AppHandle,
    manager: &SessionManager,
    session_id: &str,
    remote_path: &str,
    local_dir: &str,
) -> Result<TransferEvent> {
    let trimmed = remote_path.trim_end_matches('/');
    let base_name = Path::new(trimmed)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("root")
        .to_string();
    let parent_dir = Path::new(trimmed)
        .parent()
        .and_then(|p| p.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("/");

    let archive_name = format!("{base_name}.tar.gz");
    let expanded_dir = crate::storage::expand_tilde(local_dir);
    tokio::fs::create_dir_all(&expanded_dir).await?;
    let local_archive = expanded_dir.join(&archive_name);
    let local_archive_str = local_archive.to_string_lossy().to_string();

    let est_cmd = format!("du -sb {} 2>/dev/null | awk '{{print $1}}'", shell_escape(remote_path));
    let est_bytes = manager
        .exec_command(session_id, &est_cmd)
        .await
        .ok()
        .and_then(|s| s.trim().parse::<u64>().ok())
        .unwrap_or(0);

    let session = manager.get(session_id).await?;
    let mut channel = session.handle.channel_open_session().await?;

    let tar_cmd = if trimmed.is_empty() || trimmed == "/" {
        "tar -czf - -C / .".to_string()
    } else {
        format!(
            "tar -czf - -C {} -- {}",
            shell_escape(parent_dir),
            shell_escape(&base_name)
        )
    };
    channel.exec(true, tar_cmd).await?;

    let transfer_id = Uuid::new_v4().to_string();
    let mut dst = File::create(&local_archive).await?;
    let mut transferred: u64 = 0;
    let started = Instant::now();
    let mut last_emit = Instant::now();
    let mut exit_status: Option<u32> = None;
    let mut stderr_buf = Vec::new();

    while let Some(msg) = channel.wait().await {
        match msg {
            ChannelMsg::Data { data } => {
                dst.write_all(&data).await?;
                transferred += data.len() as u64;
                if last_emit.elapsed().as_millis() >= 120 {
                    let elapsed = started.elapsed().as_secs_f64().max(0.001);
                    let evt = TransferEvent {
                        id: transfer_id.clone(),
                        session_id: session_id.to_string(),
                        direction: "download".into(),
                        file_name: format!("{archive_name} (打包)"),
                        local_path: local_archive_str.clone(),
                        remote_path: remote_path.to_string(),
                        transferred_bytes: transferred,
                        total_bytes: est_bytes.max(transferred),
                        speed_bps: transferred as f64 / elapsed,
                        status: "running".into(),
                        error: None,
                    };
                    let _ = app.emit("sftp-transfer-progress", &evt);
                    last_emit = Instant::now();
                }
            }
            ChannelMsg::ExtendedData { data, .. } => {
                stderr_buf.extend_from_slice(&data);
            }
            ChannelMsg::ExitStatus { exit_status: code } => {
                exit_status = Some(code);
            }
            ChannelMsg::Eof | ChannelMsg::Close => break,
            _ => {}
        }
    }
    dst.flush().await?;
    drop(dst);

    if let Some(code) = exit_status {
        if code != 0 {
            let _ = tokio::fs::remove_file(&local_archive).await;
            let err_text = String::from_utf8_lossy(&stderr_buf).trim().to_string();
            return Err(anyhow!(
                "远端打包失败 (exit {code}): {}",
                if err_text.is_empty() { "tar 执行错误".into() } else { err_text }
            ));
        }
    }

    let elapsed = started.elapsed().as_secs_f64().max(0.001);
    let done = TransferEvent {
        id: transfer_id,
        session_id: session_id.to_string(),
        direction: "download".into(),
        file_name: archive_name,
        local_path: local_archive_str,
        remote_path: remote_path.to_string(),
        transferred_bytes: transferred,
        total_bytes: transferred,
        speed_bps: transferred as f64 / elapsed,
        status: "completed".into(),
        error: None,
    };
    let _ = app.emit("sftp-transfer-progress", &done);
    Ok(done)
}

pub async fn remote_file_action(
    manager: &SessionManager,
    session_id: &str,
    action: &str,
    path: &str,
    arg: Option<&str>,
) -> Result<()> {
    // Fast path for mkdir / rename using the persistent browse SFTP session
    if matches!(action, "mkdir" | "rename") {
        if let Ok(session) = manager.get(session_id).await {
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

fn join_remote_path(dir: &str, name: &str) -> String {
    if dir == "/" {
        format!("/{name}")
    } else {
        format!("{}/{}", dir.trim_end_matches('/'), name)
    }
}

fn split_remote_parent_and_name(path: &str) -> Option<(String, String)> {
    let trimmed = path.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    match trimmed.rfind('/') {
        Some(0) => Some(("/".to_string(), trimmed[1..].to_string())),
        Some(idx) => Some((trimmed[..idx].to_string(), trimmed[idx + 1..].to_string())),
        None => Some((".".to_string(), trimmed.to_string())),
    }
}

fn shell_escape(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

fn format_mode(mode: u32, is_dir: bool, is_symlink: bool) -> String {
    let prefix = if is_symlink {
        'l'
    } else if is_dir {
        'd'
    } else {
        '-'
    };
    let bits = [
        (0o400, 'r'),
        (0o200, 'w'),
        (0o100, 'x'),
        (0o040, 'r'),
        (0o020, 'w'),
        (0o010, 'x'),
        (0o004, 'r'),
        (0o002, 'w'),
        (0o001, 'x'),
    ];
    let mut out = String::with_capacity(10);
    out.push(prefix);
    for (mask, ch) in bits {
        out.push(if mode & mask != 0 { ch } else { '-' });
    }
    out
}

fn parse_ls_line(line: &str, cwd: &str) -> Option<RemoteFileEntry> {
    if line.starts_with("total ") || line.trim().is_empty() {
        return None;
    }
    let parts: Vec<&str> = line.split_whitespace().collect();
    if parts.len() < 8 {
        return None;
    }
    let permissions = parts[0].to_string();
    let owner = parts[2].to_string();
    let group = parts[3].to_string();
    let size = parts[4].parse::<u64>().unwrap_or(0);
    let modified_at = format!("{} {}", parts[5], parts[6]);
    let raw_name = parts[7..].join(" ");
    let name = raw_name.split(" -> ").next().unwrap_or(&raw_name).to_string();
    if name == "." || name == ".." {
        return None;
    }
    let is_dir = permissions.starts_with('d');
    let is_symlink = permissions.starts_with('l');
    Some(RemoteFileEntry {
        path: join_remote_path(cwd, &name),
        name,
        is_dir,
        is_symlink,
        size,
        modified_at,
        permissions,
        owner,
        group,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_clean_remote_path() {
        assert_eq!(normalize_clean_remote_path("/var//log/", None), Some("/var/log".into()));
        assert_eq!(normalize_clean_remote_path("/", None), Some("/".into()));
        assert_eq!(normalize_clean_remote_path("~", Some("/root")), Some("/root".into()));
        assert_eq!(normalize_clean_remote_path("~/a/b", Some("/home/u/")), Some("/home/u/a/b".into()));
        assert_eq!(normalize_clean_remote_path("/a/../b", None), None);
        assert_eq!(normalize_clean_remote_path("rel/dir", None), None);
        assert_eq!(normalize_clean_remote_path("~", None), None);
    }

    #[test]
    fn test_join_and_escape() {
        assert_eq!(join_remote_path("/", "etc"), "/etc");
        assert_eq!(join_remote_path("/var/log/", "syslog"), "/var/log/syslog");
        assert_eq!(shell_escape("a'b c"), "'a'\\''b c'");
    }

    #[test]
    fn test_format_mode_and_parse_ls() {
        assert_eq!(format_mode(0o755, true, false), "drwxr-xr-x");
        assert_eq!(format_mode(0o644, false, false), "-rw-r--r--");
        let parsed = parse_ls_line("-rw-r--r-- 1 root root 1024 2026-12-01 10:00 hello world.txt", "/root").unwrap();
        assert_eq!(parsed.name, "hello world.txt");
        assert_eq!(parsed.path, "/root/hello world.txt");
        assert_eq!(parsed.size, 1024);
        assert!(!parsed.is_dir);
    }

    #[test]
    fn test_pack_local_to_tar_gz() {
        let base = std::env::temp_dir().join(format!("rs-pack-test-{}", Uuid::new_v4()));
        let folder = base.join("sample_dir");
        std::fs::create_dir_all(folder.join("sub")).unwrap();
        std::fs::write(folder.join("sub/hello.txt"), b"rainshell").unwrap();
        let archive = base.join("sample_dir.tar.gz");
        pack_local_to_tar_gz(&folder, "sample_dir", &archive).unwrap();
        assert!(archive.exists());
        assert!(std::fs::metadata(&archive).unwrap().len() > 0);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn test_split_remote_parent_and_name() {
        assert_eq!(
            split_remote_parent_and_name("/var/log/my app/-weird.log"),
            Some(("/var/log/my app".to_string(), "-weird.log".to_string()))
        );
        assert_eq!(
            split_remote_parent_and_name("/etc/"),
            Some(("/".to_string(), "etc".to_string()))
        );
        assert_eq!(split_remote_parent_and_name("/"), None);
    }
}
