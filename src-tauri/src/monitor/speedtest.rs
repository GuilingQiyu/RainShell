use crate::models::SpeedTestProgress;
use crate::ssh::session::SessionManager;
use anyhow::{anyhow, Result};
use rand::RngCore;
use russh::ChannelMsg;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::Mutex;

const PHASE_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct SpeedTestRegistry {
    active: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl SpeedTestRegistry {
    pub async fn register(&self, session_id: &str) -> Arc<AtomicBool> {
        let mut guard = self.active.lock().await;
        if let Some(prev) = guard.get(session_id) {
            prev.store(true, Ordering::SeqCst);
        }
        let flag = Arc::new(AtomicBool::new(false));
        guard.insert(session_id.to_string(), flag.clone());
        flag
    }

    pub async fn cancel(&self, session_id: &str) {
        if let Some(flag) = self.active.lock().await.remove(session_id) {
            flag.store(true, Ordering::SeqCst);
        }
    }

    pub async fn clear_if_same(&self, session_id: &str, flag: &Arc<AtomicBool>) {
        let mut guard = self.active.lock().await;
        if let Some(existing) = guard.get(session_id) {
            if Arc::ptr_eq(existing, flag) {
                guard.remove(session_id);
            }
        }
    }
}

/// Real bidirectional SSH stream speed test with cancellation, per-phase timeout,
/// non-compressible payloads, and end-to-end upload completion confirmation.
pub async fn run_speed_test(
    app: AppHandle,
    manager: &SessionManager,
    registry: &SpeedTestRegistry,
    session_id: &str,
    size_mb: u32,
) -> Result<SpeedTestProgress> {
    let size_mb = size_mb.clamp(4, 64);
    let total_bytes = (size_mb as u64) * 1024 * 1024;
    let session = manager.get(session_id).await?;
    let cancelled = registry.register(session_id).await;

    let result = run_speed_test_inner(
        &app,
        &session,
        session_id,
        size_mb,
        total_bytes,
        &cancelled,
    )
    .await;

    registry.clear_if_same(session_id, &cancelled).await;
    result
}

async fn run_speed_test_inner(
    app: &AppHandle,
    session: &Arc<crate::ssh::session::ActiveSshSession>,
    session_id: &str,
    size_mb: u32,
    total_bytes: u64,
    cancelled: &Arc<AtomicBool>,
) -> Result<SpeedTestProgress> {
    // Phase 1: Download benchmark (Server -> Client) using non-compressible pseudo-random bytes
    let mut dl_channel = session.handle.channel_open_session().await?;
    let dl_cmd = format!(
        "if command -v openssl >/dev/null 2>&1; then openssl rand {total_bytes}; \
         elif [ -r /dev/urandom ]; then head -c {total_bytes} /dev/urandom; \
         else dd if=/dev/zero bs=1M count={size_mb} status=none; fi"
    );
    dl_channel.exec(true, dl_cmd).await?;

    let dl_start = Instant::now();
    let mut dl_bytes: u64 = 0;
    let mut last_emit = Instant::now();

    loop {
        if cancelled.load(Ordering::SeqCst) {
            let _ = dl_channel.close().await;
            return emit_cancelled(app, session_id, 0.0, 0.0);
        }
        let remaining = PHASE_TIMEOUT.saturating_sub(dl_start.elapsed());
        if remaining.is_zero() {
            let _ = dl_channel.close().await;
            return Err(anyhow!("下载测速超时（超过 60 秒）"));
        }
        match tokio::time::timeout(Duration::from_millis(500).min(remaining), dl_channel.wait()).await {
            Ok(Some(ChannelMsg::Data { data })) => {
                dl_bytes += data.len() as u64;
                let elapsed = dl_start.elapsed().as_secs_f64().max(0.001);
                let dl_bps = dl_bytes as f64 / elapsed;
                if last_emit.elapsed().as_millis() >= 120 {
                    let _ = app.emit(
                        "speedtest-progress",
                        SpeedTestProgress {
                            session_id: session_id.to_string(),
                            phase: "download".into(),
                            download_bps: dl_bps,
                            upload_bps: 0.0,
                            progress_pct: ((dl_bytes as f64 / total_bytes as f64) * 50.0).min(50.0),
                            message: None,
                        },
                    );
                    last_emit = Instant::now();
                }
            }
            Ok(Some(ChannelMsg::Eof | ChannelMsg::Close)) | Ok(None) => break,
            Ok(_) => {}
            Err(_) => continue, // re-check cancel flag and overall timeout
        }
    }
    let dl_bps = dl_bytes as f64 / dl_start.elapsed().as_secs_f64().max(0.001);

    if cancelled.load(Ordering::SeqCst) {
        return emit_cancelled(app, session_id, dl_bps, 0.0);
    }

    // Phase 2: Upload benchmark (Client -> Server) using random 64KB chunk
    let mut ul_channel = session.handle.channel_open_session().await?;
    ul_channel.exec(true, "cat > /dev/null").await?;

    let mut chunk = vec![0u8; 64 * 1024];
    rand::thread_rng().fill_bytes(&mut chunk);
    let ul_start = Instant::now();
    let mut ul_bytes: u64 = 0;
    last_emit = Instant::now();

    while ul_bytes < total_bytes {
        if cancelled.load(Ordering::SeqCst) {
            let _ = ul_channel.close().await;
            return emit_cancelled(app, session_id, dl_bps, 0.0);
        }
        if ul_start.elapsed() >= PHASE_TIMEOUT {
            let _ = ul_channel.close().await;
            return Err(anyhow!("上传测速超时（超过 60 秒）"));
        }
        let remain = (total_bytes - ul_bytes) as usize;
        let to_send = remain.min(chunk.len());
        tokio::time::timeout(Duration::from_secs(15), ul_channel.data(&chunk[..to_send]))
            .await
            .map_err(|_| anyhow!("上传写入超时"))??;
        ul_bytes += to_send as u64;
        let elapsed = ul_start.elapsed().as_secs_f64().max(0.001);
        let ul_bps = ul_bytes as f64 / elapsed;
        if last_emit.elapsed().as_millis() >= 120 {
            let _ = app.emit(
                "speedtest-progress",
                SpeedTestProgress {
                    session_id: session_id.to_string(),
                    phase: "upload".into(),
                    download_bps: dl_bps,
                    upload_bps: ul_bps,
                    progress_pct: 50.0 + ((ul_bytes as f64 / total_bytes as f64) * 48.0).min(48.0),
                    message: None,
                },
            );
            last_emit = Instant::now();
        }
    }
    let _ = ul_channel.eof().await;

    // Wait for remote `cat` to finish draining and close the channel so upload speed reflects wire throughput
    let drain_deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < drain_deadline {
        if cancelled.load(Ordering::SeqCst) {
            let _ = ul_channel.close().await;
            return emit_cancelled(app, session_id, dl_bps, 0.0);
        }
        match tokio::time::timeout(Duration::from_millis(300), ul_channel.wait()).await {
            Ok(Some(ChannelMsg::Close | ChannelMsg::ExitStatus { .. })) | Ok(None) => break,
            Ok(_) => {}
            Err(_) => continue,
        }
    }
    let ul_bps = ul_bytes as f64 / ul_start.elapsed().as_secs_f64().max(0.001);

    let final_report = SpeedTestProgress {
        session_id: session_id.to_string(),
        phase: "done".into(),
        download_bps: dl_bps,
        upload_bps: ul_bps,
        progress_pct: 100.0,
        message: Some(format!("测试完成 ({size_mb} MB 不可压缩双向流)")),
    };
    let _ = app.emit("speedtest-progress", &final_report);
    Ok(final_report)
}

fn emit_cancelled(
    app: &AppHandle,
    session_id: &str,
    download_bps: f64,
    upload_bps: f64,
) -> Result<SpeedTestProgress> {
    let evt = SpeedTestProgress {
        session_id: session_id.to_string(),
        phase: "error".into(),
        download_bps,
        upload_bps,
        progress_pct: 0.0,
        message: Some("测速已取消".into()),
    };
    let _ = app.emit("speedtest-progress", &evt);
    Ok(evt)
}
