use super::path_utils::{join_remote_path, normalize_clean_remote_path, parse_ls_line, shell_escape};
use crate::models::RemoteFileEntry;
use chrono::{DateTime, Utc};

const MARKER_CWD: &str = "===RS_CWD===";
const MARKER_ERR: &str = "===RS_DIR_ERR===";
const MARKER_GNU_FIND: &str = "===RS_FMT:GNU_FIND===";
const MARKER_PY3: &str = "===RS_FMT:PY3===";
const MARKER_LS: &str = "===RS_FMT:LS===";

pub enum FastListOutcome {
    Success {
        cwd: String,
        entries: Vec<RemoteFileEntry>,
    },
    LogicalError(String),
    Unsupported,
}

const PY3_SCANDIR_SNIPPET: &str = r#"python3 -c '
import os, stat, pwd, grp, sys
out = sys.stdout.buffer
def mode_str(m):
    ft = "l" if stat.S_ISLNK(m) else "d" if stat.S_ISDIR(m) else "-"
    bits = ((0o400,"r"),(0o200,"w"),(0o100,"x"),(0o040,"r"),(0o020,"w"),(0o010,"x"),(0o004,"r"),(0o002,"w"),(0o001,"x"))
    return ft + "".join(c if m & b else "-" for b, c in bits)
with os.scandir(".") as it:
    for e in it:
        try:
            st = e.stat(follow_symlinks=False)
            is_link = stat.S_ISLNK(st.st_mode)
            yt = "d" if stat.S_ISDIR(st.st_mode) else "f"
            if is_link:
                try:
                    tst = e.stat(follow_symlinks=True)
                    yt = "d" if stat.S_ISDIR(tst.st_mode) else "f"
                except OSError:
                    yt = "N"
            try: u = pwd.getpwuid(st.st_uid).pw_name
            except Exception: u = str(st.st_uid)
            try: g = grp.getgrgid(st.st_gid).gr_name
            except Exception: g = str(st.st_gid)
            rec = (mode_str(st.st_mode), str(st.st_size), str(int(st.st_mtime)), u, g, yt, e.name)
            for f in rec:
                out.write(os.fsencode(f) + b"\0")
        except OSError:
            continue
'"#;

/// Builds a single 1-RTT POSIX shell script to change directory and list all entries
/// with full metadata using NUL-delimited GNU `find` (preferred), Python3 `scandir`, or `ls -la`.
pub fn build_fast_list_script(
    requested_path: Option<&str>,
    remembered_cwd: Option<&str>,
    home_dir: Option<&str>,
    resolve_symlink: bool,
) -> String {
    let raw_target = match requested_path
        .map(str::trim)
        .filter(|p| !p.is_empty())
    {
        Some(p) => p.to_string(),
        None => match remembered_cwd.filter(|p| !p.is_empty()) {
            Some(prev) => prev.to_string(),
            None => home_dir.unwrap_or("~").to_string(),
        },
    };

    let clean_abs = if !resolve_symlink {
        normalize_clean_remote_path(&raw_target, home_dir)
    } else {
        None
    };

    let cd_expr = if raw_target == "~" {
        r#"cd -P -- "${HOME:-/}""#.to_string()
    } else if let Some(rest) = raw_target.strip_prefix("~/") {
        let escaped_rest = shell_escape(rest);
        if resolve_symlink {
            format!(r#"cd -P -- "${{HOME:-/}}"/{escaped_rest}"#)
        } else {
            format!(r#"cd -- "${{HOME:-/}}"/{escaped_rest}"#)
        }
    } else {
        let escaped = shell_escape(&raw_target);
        if resolve_symlink {
            format!("cd -P -- {escaped}")
        } else {
            format!("cd -- {escaped}")
        }
    };

    let cwd_line = match clean_abs {
        Some(ref clean) => format!("printf '{MARKER_CWD}\\n%s\\n' {}", shell_escape(clean)),
        None => format!("printf '{MARKER_CWD}\\n%s\\n' \"$(pwd -P)\""),
    };

    format!(
        r#"if ! {cd_expr} 2>/dev/null; then
  printf '{MARKER_ERR}\n%s\n' {err_target}
  exit 1
fi
{cwd_line}
if find . -maxdepth 0 -printf '' >/dev/null 2>&1; then
  printf '{MARKER_GNU_FIND}\n'
  LC_ALL=C find . -maxdepth 1 -mindepth 1 -printf '%M\0%s\0%T@\0%u\0%g\0%Y\0%P\0' 2>/dev/null
elif command -v python3 >/dev/null 2>&1; then
  printf '{MARKER_PY3}\n'
  {PY3_SCANDIR_SNIPPET}
else
  printf '{MARKER_LS}\n'
  LC_ALL=C ls -la --time-style=long-iso 2>/dev/null || LC_ALL=C ls -la 2>/dev/null
fi"#,
        err_target = shell_escape(&raw_target)
    )
}

fn format_mtime(raw: &str) -> String {
    let secs = raw
        .split('.')
        .next()
        .and_then(|s| s.trim().parse::<i64>().ok())
        .unwrap_or(0);
    DateTime::<Utc>::from_timestamp(secs, 0)
        .map(|dt| dt.format("%Y/%m/%d %H:%M").to_string())
        .unwrap_or_else(|| "-".into())
}

fn sort_entries(entries: &mut [RemoteFileEntry]) {
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

pub fn parse_fast_list_output(raw: &[u8]) -> FastListOutcome {
    if let Some(err_pos) = find_subslice(raw, MARKER_ERR.as_bytes()) {
        let rest = &raw[err_pos + MARKER_ERR.len()..];
        let target = String::from_utf8_lossy(rest)
            .lines()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("")
            .trim()
            .to_string();
        return FastListOutcome::LogicalError(format!("读取目录失败: {target} (目录不存在或无权访问)"));
    }

    let Some(cwd_pos) = find_subslice(raw, MARKER_CWD.as_bytes()) else {
        return FastListOutcome::Unsupported;
    };
    let after_cwd = &raw[cwd_pos + MARKER_CWD.len()..];
    let after_cwd = after_cwd.strip_prefix(b"\n").unwrap_or(after_cwd);
    let Some(nl_pos) = after_cwd.iter().position(|&b| b == b'\n') else {
        return FastListOutcome::Unsupported;
    };
    let cwd = String::from_utf8_lossy(&after_cwd[..nl_pos])
        .trim()
        .to_string();
    if cwd.is_empty() {
        return FastListOutcome::Unsupported;
    }
    let body = &after_cwd[nl_pos + 1..];

    let nul_marker = if let Some(rest) = body.strip_prefix(MARKER_GNU_FIND.as_bytes()) {
        Some(rest.strip_prefix(b"\n").unwrap_or(rest))
    } else if let Some(rest) = body.strip_prefix(MARKER_PY3.as_bytes()) {
        Some(rest.strip_prefix(b"\n").unwrap_or(rest))
    } else {
        None
    };

    if let Some(data) = nul_marker {
        let fields: Vec<&[u8]> = data.split(|&b| b == 0).collect();
        let mut entries = Vec::with_capacity(fields.len() / 7);
        for chunk in fields.chunks_exact(7) {
            let perm = String::from_utf8_lossy(chunk[0]).to_string();
            let size = String::from_utf8_lossy(chunk[1])
                .trim()
                .parse::<u64>()
                .unwrap_or(0);
            let mtime = format_mtime(&String::from_utf8_lossy(chunk[2]));
            let owner = String::from_utf8_lossy(chunk[3]).to_string();
            let group = String::from_utf8_lossy(chunk[4]).to_string();
            let y_type = String::from_utf8_lossy(chunk[5]).to_string();
            let name = String::from_utf8_lossy(chunk[6]).to_string();
            if name.is_empty() || name == "." || name == ".." {
                continue;
            }
            let is_symlink = perm.starts_with('l');
            let is_dir = perm.starts_with('d') || y_type.trim() == "d";
            entries.push(RemoteFileEntry {
                path: join_remote_path(&cwd, &name),
                name,
                is_dir,
                is_symlink,
                size,
                modified_at: mtime,
                permissions: perm,
                owner,
                group,
            });
        }
        sort_entries(&mut entries);
        return FastListOutcome::Success { cwd, entries };
    }

    if let Some(rest) = body.strip_prefix(MARKER_LS.as_bytes()) {
        let text = String::from_utf8_lossy(rest);
        let mut entries = Vec::new();
        for line in text.lines() {
            if let Some(entry) = parse_ls_line(line, &cwd) {
                entries.push(entry);
            }
        }
        sort_entries(&mut entries);
        return FastListOutcome::Success { cwd, entries };
    }

    FastListOutcome::Unsupported
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_gnu_find_nul_records() {
        let mut raw = b"===RS_CWD===\n/\n===RS_FMT:GNU_FIND===\n".to_vec();
        // dir
        raw.extend_from_slice(b"drwxr-xr-x\04096\01700000000.123\0root\0root\0d\0etc\0");
        // symlink pointing to a directory (`/bin -> usr/bin`)
        raw.extend_from_slice(b"lrwxrwxrwx\07\01700000000.0\0root\0root\0d\0bin\0");
        // file with spaces and CJK
        raw.extend_from_slice(
            "-rw-r--r--\01234\01700000000.0\0ubuntu\0ubuntu\0f\0你好 world.txt\0".as_bytes(),
        );

        match parse_fast_list_output(&raw) {
            FastListOutcome::Success { cwd, entries } => {
                assert_eq!(cwd, "/");
                assert_eq!(entries.len(), 3);
                // Directories sorted first (bin before etc)
                assert_eq!(entries[0].name, "bin");
                assert!(entries[0].is_dir);
                assert!(entries[0].is_symlink);
                assert_eq!(entries[0].path, "/bin");

                assert_eq!(entries[1].name, "etc");
                assert!(entries[1].is_dir);
                assert!(!entries[1].is_symlink);

                assert_eq!(entries[2].name, "你好 world.txt");
                assert!(!entries[2].is_dir);
                assert_eq!(entries[2].size, 1234);
                assert_eq!(entries[2].owner, "ubuntu");
            }
            _ => panic!("expected Success"),
        }
    }

    #[test]
    fn test_parse_dir_err_and_ls_fallback() {
        let err_raw = b"===RS_DIR_ERR===\n/root/secret\n";
        match parse_fast_list_output(err_raw) {
            FastListOutcome::LogicalError(msg) => assert!(msg.contains("/root/secret")),
            _ => panic!("expected LogicalError"),
        }

        let ls_raw = b"===RS_CWD===\n/tmp\n===RS_FMT:LS===\ntotal 4\ndrwxr-xr-x 2 root root 4096 2026-12-01 10:00 demo\n";
        match parse_fast_list_output(ls_raw) {
            FastListOutcome::Success { cwd, entries } => {
                assert_eq!(cwd, "/tmp");
                assert_eq!(entries.len(), 1);
                assert_eq!(entries[0].name, "demo");
                assert!(entries[0].is_dir);
            }
            _ => panic!("expected Success"),
        }

        assert!(matches!(
            parse_fast_list_output(b"unexpected"),
            FastListOutcome::Unsupported
        ));
    }
}
