use crate::models::SpeedTestProgress;
use crate::ssh::session::SessionManager;
use anyhow::Result;
use russh::ChannelMsg;
use std::time::Instant;
use tauri::{AppHandle, Emitter};

/// FIX #5 (FinalShell Speed Test stuck at `下载 - /s` and `上传 - /s`):
/// Streams real payloads directly across the active SSH connection (zero disk writes on remote):
///   - Download test: executes `dd if=/dev/zero bs=1M count=<size_mb> status=none` and measures RX bytes/sec
///   - Upload test: executes `cat > /dev/null` and streams chunked buffers measuring TX bytes/sec
pub async fn run_speed_test(
    app: AppHandle,
    manager: &SessionManager,
    session_id: &str,
    size_mb: u32,
) -> Result<SpeedTestProgress> {
    let size_mb = size_mb.clamp(4, 64);
    let total_bytes = (size_mb as u64) * 1024 * 1024;
    let session = manager.get(session_id).await?;

    // Phase 1: Download benchmark (Server -> Client)
    let mut dl_channel = {
        let h = session.handle.lock().await;
        h.channel_open_session().await?
    };
    dl_channel
        .exec(true, format!("dd if=/dev/zero bs=1M count={size_mb} status=none"))
        .await?;

    let dl_start = Instant::now();
    let mut dl_bytes: u64 = 0;
    let mut last_emit = Instant::now();

    while let Some(msg) = dl_channel.wait().await {
        match msg {
            ChannelMsg::Data { data } => {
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
            ChannelMsg::Eof | ChannelMsg::Close => break,
            _ => {}
        }
    }
    let dl_bps = dl_bytes as f64 / dl_start.elapsed().as_secs_f64().max(0.001);

    // Phase 2: Upload benchmark (Client -> Server)
    let ul_channel = {
        let h = session.handle.lock().await;
        h.channel_open_session().await?
    };
    ul_channel.exec(true, "cat > /dev/null").await?;

    let chunk = vec![0x55u8; 64 * 1024];
    let ul_start = Instant::now();
    let mut ul_bytes: u64 = 0;
    last_emit = Instant::now();

    while ul_bytes < total_bytes {
        let remain = (total_bytes - ul_bytes) as usize;
        let to_send = remain.min(chunk.len());
        ul_channel.data(&chunk[..to_send]).await?;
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
                    progress_pct: 50.0 + ((ul_bytes as f64 / total_bytes as f64) * 50.0).min(50.0),
                    message: None,
                },
            );
            last_emit = Instant::now();
        }
    }
    let _ = ul_channel.eof().await;
    let ul_bps = ul_bytes as f64 / ul_start.elapsed().as_secs_f64().max(0.001);

    let final_report = SpeedTestProgress {
        session_id: session_id.to_string(),
        phase: "done".into(),
        download_bps: dl_bps,
        upload_bps: ul_bps,
        progress_pct: 100.0,
        message: Some(format!("测试完成 ({size_mb} MB 双向流)")),
    };
    let _ = app.emit("speedtest-progress", &final_report);
    Ok(final_report)
}
