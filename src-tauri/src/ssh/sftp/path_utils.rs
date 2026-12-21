use crate::models::RemoteFileEntry;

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

pub(super) fn is_remote_logical_error(err: &russh_sftp::client::error::Error) -> bool {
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


pub(super) fn join_remote_path(dir: &str, name: &str) -> String {
    if dir == "/" {
        format!("/{name}")
    } else {
        format!("{}/{}", dir.trim_end_matches('/'), name)
    }
}

pub(super) fn split_remote_parent_and_name(path: &str) -> Option<(String, String)> {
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

pub(super) fn shell_escape(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

pub(super) fn format_mode(mode: u32, is_dir: bool, is_symlink: bool) -> String {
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

pub(super) fn parse_ls_line(line: &str, cwd: &str) -> Option<RemoteFileEntry> {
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
    use uuid::Uuid;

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
        super::super::archive::pack_local_to_tar_gz(&folder, "sample_dir", &archive).unwrap();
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
