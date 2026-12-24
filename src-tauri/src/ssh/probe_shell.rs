use crate::ssh::session::ClientHandler;
use anyhow::{anyhow, Result};
use russh::client::Handle;
use russh::{Channel, ChannelMsg};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use uuid::Uuid;

const READY_MARKER: &[u8] = b"___RS_READY___\n";

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() {
        return Some(0);
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// Pure framing extractor for unit testing and stream parsing.
/// Returns `Some((payload_bytes, exit_code, consumed_end_idx))` when both begin and end markers are present.
fn extract_framed_payload(buf: &[u8], token: &str) -> Option<(Vec<u8>, i32, usize)> {
    let begin_marker = format!("___RS_B_{token}___\n");
    let end_prefix = format!("\n___RS_E_{token}_");
    let begin_pos = find_subslice(buf, begin_marker.as_bytes())?;
    let payload_start = begin_pos + begin_marker.len();
    let tail = &buf[payload_start..];
    let rel_end = find_subslice(tail, end_prefix.as_bytes())?;
    let after_prefix = payload_start + rel_end + end_prefix.len();
    let suffix_tail = &buf[after_prefix..];
    let close_pos = find_subslice(suffix_tail, b"___\n")?;
    let rc_bytes = &suffix_tail[..close_pos];
    let rc = std::str::from_utf8(rc_bytes)
        .ok()
        .and_then(|s| s.trim().parse::<i32>().ok())
        .unwrap_or(0);
    let payload = buf[payload_start..payload_start + rel_end].to_vec();
    let consumed_end = after_prefix + close_pos + 4;
    Some((payload, rc, consumed_end))
}

/// A long-lived, non-interactive POSIX shell channel (`/bin/sh -s`) used to run
/// monitoring probes, history fetches, and fast directory listings in 1 RTT without
/// paying `channel_open_session` on every call.
pub struct ProbeShell {
    channel: Channel<russh::client::Msg>,
    buf: Vec<u8>,
}

impl ProbeShell {
    pub async fn spawn(handle: &Handle<ClientHandler>) -> Result<Self> {
        let channel = tokio::time::timeout(
            Duration::from_secs(6),
            handle.channel_open_session(),
        )
        .await
        .map_err(|_| anyhow!("打开持久探针通道超时"))??;

        channel
            .exec(true, "PS1='' PS2='' LC_ALL=C exec /bin/sh -s")
            .await
            .map_err(|e| anyhow!("启动探针 Shell 失败: {e}"))?;

        channel
            .data(&b"printf '___RS_READY___\\n'\n"[..])
            .await
            .map_err(|e| anyhow!("探针握手发送失败: {e}"))?;

        let mut shell = Self {
            channel,
            buf: Vec::with_capacity(8192),
        };

        let deadline = Instant::now() + Duration::from_secs(4);
        loop {
            if let Some(pos) = find_subslice(&shell.buf, READY_MARKER) {
                let consumed = pos + READY_MARKER.len();
                shell.buf.drain(..consumed);
                return Ok(shell);
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(anyhow!("远端未响应 POSIX 探针握手"));
            }
            match tokio::time::timeout(remaining, shell.channel.wait()).await {
                Ok(Some(ChannelMsg::Data { data })) => {
                    shell.buf.extend_from_slice(&data);
                }
                Ok(Some(ChannelMsg::ExtendedData { .. })) => {
                    // Ignore stderr noise (e.g. MOTD/profile warnings)
                }
                Ok(Some(ChannelMsg::Eof | ChannelMsg::Close)) | Ok(None) => {
                    return Err(anyhow!("探针 Shell 在握手阶段关闭"));
                }
                Ok(Some(_)) => {}
                Err(_) => return Err(anyhow!("等待探针 Shell 握手超时")),
            }
        }
    }

    pub async fn run_script(
        &mut self,
        script: &str,
        timeout: Duration,
    ) -> Result<(Vec<u8>, i32)> {
        let token = Uuid::new_v4().simple().to_string();
        // Wrap script in a subshell with stdin redirected from /dev/null so commands inside
        // cannot consume the parent `/bin/sh -s` command stream or mutate cwd/options/exit.
        let framed = format!(
            "printf '___RS_B_{token}___\\n'\n(\n{script}\n) </dev/null\n__rs_rc=$?\nprintf '\\n___RS_E_{token}_%d___\\n' \"$__rs_rc\"\n"
        );
        self.channel
            .data(framed.as_bytes())
            .await
            .map_err(|e| anyhow!("发送探针脚本失败: {e}"))?;

        let deadline = Instant::now() + timeout;
        loop {
            if let Some((payload, rc, consumed)) = extract_framed_payload(&self.buf, &token) {
                self.buf.drain(..consumed);
                return Ok((payload, rc));
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(anyhow!("探针脚本执行超时"));
            }
            match tokio::time::timeout(remaining, self.channel.wait()).await {
                Ok(Some(ChannelMsg::Data { data })) => {
                    self.buf.extend_from_slice(&data);
                }
                Ok(Some(ChannelMsg::ExtendedData { .. })) => {
                    // Ignore stderr so stdout framing stays clean
                }
                Ok(Some(ChannelMsg::Eof | ChannelMsg::Close)) | Ok(None) => {
                    return Err(anyhow!("探针 Shell 连接已断开"));
                }
                Ok(Some(_)) => {}
                Err(_) => return Err(anyhow!("等待探针脚本返回超时")),
            }
        }
    }

    pub async fn ping_echo(&mut self) -> Result<f64> {
        let token = Uuid::new_v4().simple().to_string();
        let marker = format!("___RS_P_{token}___\n");
        let cmd = format!("printf '___RS_P_{token}___\\n'\n");
        let start = Instant::now();
        self.channel
            .data(cmd.as_bytes())
            .await
            .map_err(|e| anyhow!("发送 ping 回显失败: {e}"))?;

        let deadline = start + Duration::from_secs(3);
        loop {
            if let Some(pos) = find_subslice(&self.buf, marker.as_bytes()) {
                let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;
                self.buf.drain(..pos + marker.len());
                return Ok((elapsed_ms * 10.0).round() / 10.0);
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(anyhow!("SSH 回显超时"));
            }
            match tokio::time::timeout(remaining, self.channel.wait()).await {
                Ok(Some(ChannelMsg::Data { data })) => {
                    self.buf.extend_from_slice(&data);
                }
                Ok(Some(ChannelMsg::Eof | ChannelMsg::Close)) | Ok(None) => {
                    return Err(anyhow!("探针 Shell 已关闭"));
                }
                Ok(Some(_)) => {}
                Err(_) => return Err(anyhow!("等待 SSH 回显超时")),
            }
        }
    }

    async fn close(self) {
        let _ = self.channel.eof().await;
    }
}

/// Pool of idle persistent POSIX probe shells for concurrent 1-RTT operations.
pub struct ProbeShellPool {
    idle: Mutex<Vec<ProbeShell>>,
    unsupported: AtomicBool,
    max_idle: usize,
}

impl ProbeShellPool {
    pub fn new(max_idle: usize) -> Self {
        Self {
            idle: Mutex::new(Vec::new()),
            unsupported: AtomicBool::new(false),
            max_idle: max_idle.max(1),
        }
    }

    pub fn is_unsupported(&self) -> bool {
        self.unsupported.load(Ordering::Relaxed)
    }

    pub async fn warm_up(&self, handle: &Arc<Handle<ClientHandler>>, count: usize) {
        if self.is_unsupported() || count == 0 {
            return;
        }
        let mut handles = Vec::with_capacity(count);
        for _ in 0..count {
            let h = handle.clone();
            handles.push(tokio::spawn(async move { ProbeShell::spawn(&h).await }));
        }
        let mut spawned = Vec::new();
        for join in handles {
            if let Ok(Ok(sh)) = join.await {
                spawned.push(sh);
            }
        }
        if spawned.is_empty() {
            if self.idle.lock().await.is_empty() {
                self.unsupported.store(true, Ordering::Relaxed);
            }
            return;
        }
        let mut guard = self.idle.lock().await;
        for sh in spawned {
            if guard.len() < self.max_idle {
                guard.push(sh);
            } else {
                drop(sh);
            }
        }
    }

    async fn acquire(&self, handle: &Handle<ClientHandler>) -> Option<Result<(ProbeShell, bool)>> {
        if self.is_unsupported() {
            return None;
        }
        if let Some(sh) = self.idle.lock().await.pop() {
            return Some(Ok((sh, true)));
        }
        Some(ProbeShell::spawn(handle).await.map(|sh| (sh, false)))
    }

    async fn release(&self, sh: ProbeShell) {
        let mut guard = self.idle.lock().await;
        if guard.len() < self.max_idle {
            guard.push(sh);
        } else {
            tokio::spawn(sh.close());
        }
    }

    /// Executes `script` on a pooled probe shell (1 RTT when an idle shell is available).
    /// Returns `None` when the remote does not support POSIX `/bin/sh -s` probes.
    pub async fn exec(
        &self,
        handle: &Handle<ClientHandler>,
        script: &str,
        timeout: Duration,
    ) -> Option<Result<(Vec<u8>, i32)>> {
        let (mut shell, was_reused) = match self.acquire(handle).await? {
            Ok(pair) => pair,
            Err(e) => {
                if self.idle.lock().await.is_empty() {
                    self.unsupported.store(true, Ordering::Relaxed);
                }
                return Some(Err(e));
            }
        };

        match shell.run_script(script, timeout).await {
            Ok(res) => {
                self.release(shell).await;
                Some(Ok(res))
            }
            Err(err) => {
                tokio::spawn(shell.close());
                if !was_reused {
                    return Some(Err(err));
                }
                // Reused channel died; retry once with a fresh probe shell.
                let mut fresh = match ProbeShell::spawn(handle).await {
                    Ok(sh) => sh,
                    Err(e) => return Some(Err(e)),
                };
                match fresh.run_script(script, timeout).await {
                    Ok(res) => {
                        self.release(fresh).await;
                        Some(Ok(res))
                    }
                    Err(e) => {
                        tokio::spawn(fresh.close());
                        Some(Err(e))
                    }
                }
            }
        }
    }

    /// Measures 1-RTT latency via an echo marker on an existing probe shell.
    pub async fn ping_rtt(&self, handle: &Handle<ClientHandler>) -> Option<f64> {
        if self.is_unsupported() {
            return None;
        }
        let (mut shell, was_reused) = self.acquire(handle).await?.ok()?;
        match shell.ping_echo().await {
            Ok(ms) => {
                self.release(shell).await;
                Some(ms)
            }
            Err(_) => {
                tokio::spawn(shell.close());
                if !was_reused {
                    return None;
                }
                let mut fresh = ProbeShell::spawn(handle).await.ok()?;
                let res = fresh.ping_echo().await.ok();
                if res.is_some() {
                    self.release(fresh).await;
                } else {
                    tokio::spawn(fresh.close());
                }
                res
            }
        }
    }

    pub async fn clear(&self) {
        let shells: Vec<ProbeShell> = self.idle.lock().await.drain(..).collect();
        for sh in shells {
            tokio::spawn(sh.close());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_framed_payload() {
        let token = "abc123";
        let mut buf = b"noise before\n___RS_B_abc123___\nhello ".to_vec();
        buf.extend_from_slice(&[0xff, 0xfe]); // non-UTF-8 bytes preserved
        // Incomplete frame should return None
        assert!(extract_framed_payload(&buf, token).is_none());

        buf.extend_from_slice(b"\n___RS_E_abc123_7___\nleftover");
        let (payload, rc, consumed) = extract_framed_payload(&buf, token).expect("complete frame");
        assert_eq!(rc, 7);
        assert_eq!(payload, b"hello \xff\xfe");
        assert_eq!(&buf[consumed..], b"leftover");

        // Empty payload with rc=0
        let empty_buf = b"___RS_B_tok___\n\n___RS_E_tok_0___\n";
        let (p2, rc2, c2) = extract_framed_payload(empty_buf, "tok").expect("empty frame");
        assert_eq!(rc2, 0);
        assert!(p2.is_empty());
        assert_eq!(c2, empty_buf.len());
    }
}
