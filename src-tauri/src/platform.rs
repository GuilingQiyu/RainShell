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

    #[cfg(target_os = "macos")]
    {
        let current_path = std::env::var("PATH").unwrap_or_default();
        let extra = "/opt/homebrew/bin:/usr/local/bin:/usr/sbin:/sbin:/usr/bin:/bin";
        let merged = if current_path.is_empty() {
            extra.to_string()
        } else {
            format!("{extra}:{current_path}")
        };
        cmd.env("PATH", merged);
    }

    #[cfg(unix)]
    {
        cmd.env("LC_ALL", "C");
    }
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
