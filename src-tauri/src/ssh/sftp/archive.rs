use super::open_sftp;
use super::path_utils::{join_remote_path, shell_escape};
use crate::models::TransferEvent;
use crate::ssh::session::SessionManager;
use anyhow::{anyhow, Result};
use flate2::write::GzEncoder;
use flate2::Compression;
use russh::ChannelMsg;
use std::path::Path;
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use uuid::Uuid;

pub(super) fn pack_local_to_tar_gz(src_path: &Path, entry_name: &str, archive_path: &Path) -> Result<()> {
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

