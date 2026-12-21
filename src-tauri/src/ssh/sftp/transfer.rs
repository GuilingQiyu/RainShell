use super::open_sftp;
use super::path_utils::join_remote_path;
use crate::models::TransferEvent;
use crate::ssh::session::SessionManager;
use anyhow::{anyhow, Context, Result};
use russh_sftp::client::SftpSession;
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use uuid::Uuid;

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

