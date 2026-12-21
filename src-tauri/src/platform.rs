use std::sync::OnceLock;
use tokio::process::Command;

static MACHINE_FP: OnceLock<String> = OnceLock::new();

/// Configures subprocesses for cross-platform GUI execution:
/// - Windows: prevents flashing console windows (`CREATE_NO_WINDOW`)
/// - macOS: augments PATH so `.app` bundles can locate `/usr/sbin/traceroute` and Homebrew binaries
/// - Unix: forces `LC_ALL=C` for deterministic CLI output parsing
pub fn configure_tokio_command(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    #[cfg(unix)]
    {
        let current_path = std::env::var("PATH").unwrap_or_default();
        let extra = "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/sbin:/usr/bin:/bin";
        let merged = if current_path.is_empty() {
            extra.to_string()
        } else {
            format!("{current_path}:{extra}")
        };
        cmd.env("PATH", merged);
        cmd.env("LC_ALL", "C");
    }
}

/// Resolves a Unix CLI binary across `PATH` and standard admin directories (`/usr/sbin`, `/sbin`, etc.).
/// Useful on Linux/macOS where tools like `traceroute` or `mtr` reside in `/usr/sbin` outside non-root `PATH`.
#[cfg(unix)]
pub fn resolve_unix_binary(name: &str) -> std::path::PathBuf {
    use std::path::PathBuf;
    let candidate = PathBuf::from(name);
    if candidate.is_absolute() && candidate.is_file() {
        return candidate;
    }

    let path_var = std::env::var("PATH").unwrap_or_default();
    let extra_dirs = [
        "/usr/sbin",
        "/sbin",
        "/usr/local/sbin",
        "/usr/local/bin",
        "/opt/homebrew/sbin",
        "/opt/homebrew/bin",
        "/usr/bin",
        "/bin",
    ];

    for dir in path_var.split(':').chain(extra_dirs.iter().copied()) {
        if dir.is_empty() {
            continue;
        }
        let p = PathBuf::from(dir).join(name);
        if p.is_file() {
            return p;
        }
    }

    candidate
}

/// Returns a stable machine-local fingerprint for encrypting saved SSH/proxy secrets.
pub fn machine_fingerprint() -> &'static str {
    MACHINE_FP
        .get_or_init(|| {
            detect_machine_id().unwrap_or_else(|| {
                let user = std::env::var("USER")
                    .or_else(|_| std::env::var("USERNAME"))
                    .unwrap_or_else(|_| "rainshell-user".into());
                let host = std::env::var("HOSTNAME")
                    .or_else(|_| std::env::var("COMPUTERNAME"))
                    .unwrap_or_else(|_| "rainshell-host".into());
                format!("{user}@{host}")
            })
        })
        .as_str()
}

fn detect_machine_id() -> Option<String> {
    #[cfg(target_os = "linux")]
    {
        if let Ok(id) = std::fs::read_to_string("/etc/machine-id")
            .or_else(|_| std::fs::read_to_string("/var/lib/dbus/machine-id"))
        {
            let trimmed = id.trim().to_string();
            if !trimmed.is_empty() {
                return Some(trimmed);
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = std::process::Command::new("/usr/sbin/ioreg")
            .args(["-rd1", "-c", "IOPlatformExpertDevice"])
            .output()
        {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                for line in text.lines() {
                    if line.contains("IOPlatformUUID") {
                        if let Some((_, rhs)) = line.split_once('=') {
                            let uuid = rhs.trim().trim_matches('"').to_string();
                            if !uuid.is_empty() {
                                return Some(uuid);
                            }
                        }
                    }
                }
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        if let Ok(out) = std::process::Command::new("reg")
            .args([
                "query",
                r"HKLM\SOFTWARE\Microsoft\Cryptography",
                "/v",
                "MachineGuid",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                for line in text.lines() {
                    if line.contains("MachineGuid") {
                        if let Some(val) = line.split_whitespace().last() {
                            if !val.is_empty() {
                                return Some(val.to_string());
                            }
                        }
                    }
                }
            }
        }
    }

    None
}

/// Reads plain text from the OS clipboard using native platform APIs.
pub async fn read_system_clipboard(app: &tauri::AppHandle) -> Result<String, String> {
    #[cfg(target_os = "linux")]
    {
        let (tx, rx) = tokio::sync::oneshot::channel::<Result<String, String>>();
        let tx = std::sync::Arc::new(std::sync::Mutex::new(Some(tx)));
        let tx_main = tx.clone();

        app.run_on_main_thread(move || {
            let cb = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
            let tx_cb = tx_main.clone();
            cb.request_text(move |_, text| {
                if let Some(sender) = tx_cb.lock().ok().and_then(|mut g| g.take()) {
                    let _ = sender.send(Ok(text.map(|s| s.to_string()).unwrap_or_default()));
                }
            });
        })
        .map_err(|e| format!("无法在主线程读取剪贴板: {e}"))?;

        return match tokio::time::timeout(std::time::Duration::from_secs(2), rx).await {
            Ok(Ok(res)) => res,
            Ok(Err(_)) => Err("剪贴板读取通道已关闭".to_string()),
            Err(_) => Err("读取系统剪贴板超时".to_string()),
        };
    }

    #[cfg(target_os = "macos")]
    {
        let _ = app;
        let out = Command::new("/usr/bin/pbpaste")
            .output()
            .await
            .map_err(|e| format!("执行 pbpaste 失败: {e}"))?;
        if !out.status.success() {
            return Err("读取剪贴板失败".to_string());
        }
        return Ok(String::from_utf8_lossy(&out.stdout).to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let _ = app;
        let mut cmd = Command::new("powershell");
        configure_tokio_command(&mut cmd);
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-Clipboard -Raw",
        ]);
        let out = cmd
            .output()
            .await
            .map_err(|e| format!("执行 PowerShell Get-Clipboard 失败: {e}"))?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        return Ok(String::from_utf8_lossy(&out.stdout).to_string());
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        let _ = app;
        Err("当前平台暂不支持原生剪贴板读取".to_string())
    }
}

/// Writes plain text to the OS clipboard using native platform APIs.
pub async fn write_system_clipboard(app: &tauri::AppHandle, text: String) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
        app.run_on_main_thread(move || {
            let cb = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
            cb.set_text(&text);
            cb.store();
            let _ = tx.send(Ok(()));
        })
        .map_err(|e| format!("无法在主线程写入剪贴板: {e}"))?;

        return match tokio::time::timeout(std::time::Duration::from_secs(2), rx).await {
            Ok(Ok(res)) => res,
            Ok(Err(_)) => Err("剪贴板写入通道已关闭".to_string()),
            Err(_) => Err("写入系统剪贴板超时".to_string()),
        };
    }

    #[cfg(target_os = "macos")]
    {
        use tokio::io::AsyncWriteExt;
        let _ = app;
        let mut child = Command::new("/usr/bin/pbcopy")
            .stdin(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| format!("启动 pbcopy 失败: {e}"))?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(text.as_bytes())
                .await
                .map_err(|e| format!("写入 pbcopy 失败: {e}"))?;
        }
        let status = child
            .wait()
            .await
            .map_err(|e| format!("等待 pbcopy 失败: {e}"))?;
        return if status.success() {
            Ok(())
        } else {
            Err("写入剪贴板失败".to_string())
        };
    }

    #[cfg(target_os = "windows")]
    {
        use tokio::io::AsyncWriteExt;
        let _ = app;
        let mut cmd = Command::new("powershell");
        configure_tokio_command(&mut cmd);
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Set-Clipboard -Value ([Console]::In.ReadToEnd())",
        ])
        .stdin(std::process::Stdio::piped());
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("启动 PowerShell Set-Clipboard 失败: {e}"))?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(text.as_bytes())
                .await
                .map_err(|e| format!("写入 Set-Clipboard 失败: {e}"))?;
        }
        let status = child
            .wait()
            .await
            .map_err(|e| format!("等待 Set-Clipboard 失败: {e}"))?;
        return if status.success() {
            Ok(())
        } else {
            Err("写入剪贴板失败".to_string())
        };
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        let _ = (app, text);
        Err("当前平台暂不支持原生剪贴板写入".to_string())
    }
}
