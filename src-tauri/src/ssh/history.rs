use crate::models::RemoteCommandHistory;
use crate::ssh::session::SessionManager;
use anyhow::Result;
use std::collections::HashSet;

const MARKER_PROBE_OK: &[u8] = b"===RAINSHELL_HIST_PROBE_OK===";
const MARKER_FILE_PREFIX: &[u8] = b"===RAINSHELL_HIST_FILE:";

const POSIX_HISTORY_PROBE: &str = r#"H="${HOME:-$(cd ~ 2>/dev/null && pwd)}"
printf '===RAINSHELL_HIST_PROBE_OK===\n'
set --
for f in \
  "${HISTFILE:-}" \
  "${ZDOTDIR:-$H}/.zsh_history" \
  "$H/.zsh_history" \
  "$H/.zhistory" \
  "$H/.bash_history" \
  "${XDG_DATA_HOME:-$H/.local/share}/fish/fish_history" \
  "$H/.config/fish/fish_history" \
  "$H/.ash_history" \
  "$H/.sh_history" \
  "$H/.ksh_history" \
  "$H/.mksh_history"
do
  if [ -n "$f" ] && [ -f "$f" ] && [ -r "$f" ]; then
    dup=0
    for e in "$@"; do [ "$e" = "$f" ] && dup=1 && break; done
    [ "$dup" -eq 0 ] && set -- "$@" "$f"
  fi
done
if [ "$#" -gt 0 ]; then
  { ls -1rt "$@" 2>/dev/null || printf '%s\n' "$@"; } | while IFS= read -r fp; do
    [ -n "$fp" ] || continue
    printf '\n===RAINSHELL_HIST_FILE:%s===\n' "$fp"
    tail -n 400 "$fp" 2>/dev/null
  done
fi
"#;

const WINDOWS_HISTORY_PROBE: &str = r#"powershell -NoProfile -NonInteractive -Command "$p=(Get-PSReadLineOption).HistorySavePath; if (Test-Path $p) { Write-Output '===RAINSHELL_HIST_FILE:ConsoleHost_history.txt==='; Get-Content $p -Tail 400 -ErrorAction SilentlyContinue }""#;

pub async fn fetch_remote_history(
    sessions: &SessionManager,
    session_id: &str,
    limit: usize,
) -> Result<RemoteCommandHistory> {
    let raw = sessions
        .exec_command_bytes(session_id, POSIX_HISTORY_PROBE)
        .await?;

    let payload = if contains_subslice(&raw, MARKER_PROBE_OK) {
        raw
    } else {
        sessions
            .exec_command_bytes(session_id, WINDOWS_HISTORY_PROBE)
            .await
            .unwrap_or(raw)
    };

    Ok(parse_remote_history_output(&payload, limit))
}

fn contains_subslice(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() {
        return true;
    }
    haystack.windows(needle.len()).any(|w| w == needle)
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() {
        return Some(0);
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn split_on_marker<'a>(mut data: &'a [u8], marker: &[u8]) -> Vec<&'a [u8]> {
    let mut parts = Vec::new();
    while let Some(pos) = find_subslice(data, marker) {
        parts.push(&data[..pos]);
        data = &data[pos + marker.len()..];
    }
    parts.push(data);
    parts
}

fn source_display_label(path: &str) -> String {
    let trimmed = path.trim();
    if let Some(name) = trimmed.rsplit('/').next().filter(|s| !s.is_empty()) {
        if let Some(win_name) = name.rsplit('\\').next().filter(|s| !s.is_empty()) {
            return win_name.to_string();
        }
        return name.to_string();
    }
    trimmed.to_string()
}

fn zsh_unmetafy(bytes: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == 0x83 && i + 1 < bytes.len() {
            out.push(bytes[i + 1] ^ 0x20);
            i += 2;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    out
}

fn is_zsh_extended_body(body: &[u8]) -> bool {
    let check_prefix = |slice: &[u8]| -> bool {
        if !slice.starts_with(b": ") {
            return false;
        }
        let digits = slice[2..].iter().take_while(|b| b.is_ascii_digit()).count();
        digits >= 9 && slice.get(2 + digits) == Some(&b':')
    };
    if check_prefix(body) {
        return true;
    }
    for (idx, b) in body.iter().enumerate() {
        if *b == b'\n' && idx + 1 < body.len() && check_prefix(&body[idx + 1..]) {
            return true;
        }
    }
    false
}

fn strip_zsh_extended_prefix(line: &str) -> &str {
    let Some(rest) = line.strip_prefix(": ") else {
        return line;
    };
    let bytes = rest.as_bytes();
    let ts_len = bytes.iter().take_while(|b| b.is_ascii_digit()).count();
    if ts_len == 0 || bytes.get(ts_len) != Some(&b':') {
        return line;
    }
    let after_colon = &bytes[ts_len + 1..];
    let dur_len = after_colon.iter().take_while(|b| b.is_ascii_digit()).count();
    if dur_len == 0 || after_colon.get(dur_len) != Some(&b';') {
        return line;
    }
    &rest[ts_len + 1 + dur_len + 1..]
}

fn is_bash_timestamp_line(line: &str) -> bool {
    let Some(rest) = line.strip_prefix('#') else {
        return false;
    };
    rest.len() >= 9 && rest.bytes().all(|b| b.is_ascii_digit())
}

fn parse_zsh_history(body: &[u8]) -> Vec<String> {
    let decoded_bytes = zsh_unmetafy(body);
    let text = String::from_utf8_lossy(&decoded_bytes);
    let mut commands = Vec::new();
    let mut current: Option<String> = None;

    for raw_line in text.lines() {
        let line = raw_line.trim_end_matches('\r');
        if let Some(mut buf) = current.take() {
            if let Some(stripped) = buf.strip_suffix("\\\\") {
                buf = format!("{} {}", stripped, line.trim_start());
            } else if let Some(stripped) = buf.strip_suffix('\\') {
                buf = format!("{}\n{}", stripped, line);
            } else {
                buf.push('\n');
                buf.push_str(line);
            }

            if buf.ends_with('\\') {
                current = Some(buf);
            } else {
                commands.push(buf);
            }
            continue;
        }

        let cmd = strip_zsh_extended_prefix(line);
        if cmd.ends_with('\\') {
            current = Some(cmd.to_string());
        } else {
            commands.push(cmd.to_string());
        }
    }

    if let Some(buf) = current {
        commands.push(buf);
    }

    commands
}

fn unescape_fish_cmd(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('n') => out.push('\n'),
                Some('\\') => out.push('\\'),
                Some(other) => {
                    out.push('\\');
                    out.push(other);
                }
                None => out.push('\\'),
            }
        } else {
            out.push(c);
        }
    }
    out
}

fn parse_fish_history(body: &[u8]) -> Vec<String> {
    let text = String::from_utf8_lossy(body);
    let mut commands = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim_start();
        if let Some(rest) = trimmed.strip_prefix("- cmd: ") {
            commands.push(unescape_fish_cmd(rest));
        }
    }
    commands
}

fn parse_generic_history(body: &[u8]) -> Vec<String> {
    let text = String::from_utf8_lossy(body);
    let mut commands = Vec::new();
    for raw_line in text.lines() {
        let line = raw_line.trim_end_matches('\r');
        if is_bash_timestamp_line(line) {
            continue;
        }
        let cmd = strip_zsh_extended_prefix(line);
        commands.push(cmd.to_string());
    }
    commands
}

pub fn parse_remote_history_output(raw: &[u8], limit: usize) -> RemoteCommandHistory {
    let parts = split_on_marker(raw, MARKER_FILE_PREFIX);
    if parts.len() <= 1 {
        return RemoteCommandHistory::default();
    }

    let mut chronological_cmds: Vec<String> = Vec::new();
    let mut sources: Vec<String> = Vec::new();

    for chunk in parts.into_iter().skip(1) {
        let (path_bytes, body) = if let Some(idx) = find_subslice(chunk, b"===\r\n") {
            (&chunk[..idx], &chunk[idx + 5..])
        } else if let Some(idx) = find_subslice(chunk, b"===\n") {
            (&chunk[..idx], &chunk[idx + 4..])
        } else {
            continue;
        };

        let path = String::from_utf8_lossy(path_bytes).trim().to_string();
        if path.is_empty() {
            continue;
        }

        let label = source_display_label(&path);
        if !sources.contains(&label) {
            sources.push(label);
        }

        let lower_path = path.to_ascii_lowercase();
        let parsed = if lower_path.ends_with("zsh_history")
            || lower_path.ends_with(".zhistory")
            || is_zsh_extended_body(body)
        {
            parse_zsh_history(body)
        } else if lower_path.ends_with("fish_history") {
            parse_fish_history(body)
        } else {
            parse_generic_history(body)
        };

        chronological_cmds.extend(parsed);
    }

    let mut seen = HashSet::new();
    let mut commands = Vec::new();
    for cmd in chronological_cmds.into_iter().rev() {
        let trimmed = cmd.trim();
        if trimmed.is_empty() {
            continue;
        }
        if seen.insert(trimmed.to_string()) {
            commands.push(trimmed.to_string());
            if commands.len() >= limit {
                break;
            }
        }
    }

    sources.reverse();
    RemoteCommandHistory { commands, sources }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zsh_metafy_for_test(bytes: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        for &b in bytes {
            if b >= 0x80 || b == 0x83 {
                out.push(0x83);
                out.push(b ^ 0x20);
            } else {
                out.push(b);
            }
        }
        out
    }

    #[test]
    fn test_parse_bash_history_with_timestamps() {
        let raw = b"===RAINSHELL_HIST_PROBE_OK===\n\n===RAINSHELL_HIST_FILE:/root/.bash_history===\n#1703001000\nls -la\n#1703001005\ncd /var/log\n#1703001010\nls -la\n#1703001020\nsystemctl status nginx\n";
        let res = parse_remote_history_output(raw, 50);
        assert_eq!(res.sources, vec![".bash_history"]);
        assert_eq!(
            res.commands,
            vec!["systemctl status nginx", "ls -la", "cd /var/log"]
        );
    }

    #[test]
    fn test_parse_zsh_extended_multiline_and_metafied_utf8() {
        let chinese_cmd = zsh_metafy_for_test("echo 你好世界".as_bytes());
        let mut raw = Vec::new();
        raw.extend_from_slice(b"===RAINSHELL_HIST_PROBE_OK===\n");
        raw.extend_from_slice(b"\n===RAINSHELL_HIST_FILE:/home/u/.zsh_history===\n");
        raw.extend_from_slice(b": 1703001000:0;git status\n");
        raw.extend_from_slice(b": 1703001010:0;");
        raw.extend_from_slice(&chinese_cmd);
        raw.push(b'\n');
        raw.extend_from_slice(b": 1703001020:0;echo line1\\\nline2\n");
        raw.extend_from_slice(b": 1703001030:0;docker run --rm\\\\\n  alpine sh\n");

        let res = parse_remote_history_output(&raw, 50);
        assert_eq!(res.sources, vec![".zsh_history"]);
        assert_eq!(
            res.commands,
            vec![
                "docker run --rm alpine sh",
                "echo line1\nline2",
                "echo 你好世界",
                "git status"
            ]
        );
    }

    #[test]
    fn test_parse_fish_history() {
        let raw = br#"===RAINSHELL_HIST_PROBE_OK===

===RAINSHELL_HIST_FILE:/home/u/.local/share/fish/fish_history===
- cmd: ls -la
  when: 1703001000
- cmd: printf 'a\nb'
  when: 1703001010
  paths:
    - /tmp
- cmd: echo \\path
  when: 1703001020
"#;
        let res = parse_remote_history_output(raw, 50);
        assert_eq!(res.sources, vec!["fish_history"]);
        assert_eq!(
            res.commands,
            vec!["echo \\path", "printf 'a\nb'", "ls -la"]
        );
    }

    #[test]
    fn test_multi_file_order_and_dedup() {
        let raw = b"===RAINSHELL_HIST_PROBE_OK===\n\n===RAINSHELL_HIST_FILE:/root/.bash_history===\necho old\nwhoami\n\n===RAINSHELL_HIST_FILE:/root/.zsh_history===\n: 1703002000:0;ls\n: 1703002010:0;whoami\n";
        let res = parse_remote_history_output(raw, 50);
        assert_eq!(res.sources, vec![".zsh_history", ".bash_history"]);
        assert_eq!(res.commands, vec!["whoami", "ls", "echo old"]);

        let limited = parse_remote_history_output(raw, 2);
        assert_eq!(limited.commands, vec!["whoami", "ls"]);
    }
}
