use crate::models::ProcessDetail;
use crate::ssh::session::SessionManager;
use anyhow::Result;
use std::collections::HashMap;

/// Lists top remote processes without spawning per-PID subshells.
/// - Excludes the probe shell (`$$`), its parent (`$PPID`), and the `ps` child itself so short-lived
///   monitoring probes don't inflate `pcpu` and jump to the top of the table.
/// - Resolves `/proc/<pid>/exe` targets in a single batched `readlink -f` (or `ls -ld`) invocation
///   instead of 120+ `while read ... $(readlink ...)` forks.
const LIST_PROCESSES_SCRIPT: &str = r#"SELF_PID=$$
PARENT_PID=${PPID:-0}
PS_OUT=$(LC_ALL=C ps -eo pid=,user=,rss=,pcpu=,stat=,args= --sort=-pcpu 2>/dev/null)
printf "===PS===\n"
TOP_LINES=$(printf '%s\n' "$PS_OUT" | awk -v sp="$SELF_PID" -v pp="$PARENT_PID" '
  $1 == sp || $1 == pp { next }
  $6 == "ps" && index($0, "pid=,user=,rss=,pcpu=") > 0 { next }
  count < 120 { print; count++ }
')
printf '%s\n' "$TOP_LINES"
printf "===EXE===\n"
set --
for p in $(printf '%s\n' "$TOP_LINES" | awk '{print $1}'); do
  [ -e "/proc/$p/exe" ] && set -- "$@" "/proc/$p/exe"
done
if [ "$#" -gt 0 ]; then
  if out=$(LC_ALL=C stat -c '%n	%N' "$@" 2>/dev/null); then
    printf '%s\n' "$out"
  else
    LC_ALL=C ls -ld "$@" 2>/dev/null || true
  fi
fi
"#;

pub async fn list_processes(
    manager: &SessionManager,
    session_id: &str,
) -> Result<Vec<ProcessDetail>> {
    let out = manager
        .exec_command(session_id, LIST_PROCESSES_SCRIPT)
        .await?;
    Ok(parse_process_list_output(&out))
}

fn parse_exe_section(raw: &str) -> HashMap<u32, String> {
    let mut map = HashMap::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        // Format 1 (`stat -c '%n\t%N'`):
        // `/proc/123/exe\t'/proc/123/exe' -> '/usr/sbin/sshd'` (or `'/proc/123/exe' -> '/usr/bin/app (deleted)'`)
        if let Some((proc_path, rest)) = trimmed.split_once('\t') {
            if let Some(pid) = extract_pid_from_proc_exe(proc_path.trim()) {
                if let Some((_, rhs)) = rest.split_once("->") {
                    let target = clean_symlink_target(rhs);
                    if !target.is_empty() {
                        map.insert(pid, target);
                    }
                }
            }
            continue;
        }

        // Format 2 (`ls -ld /proc/<pid>/exe` fallback):
        // `lrwxrwxrwx 1 root root 0 Dec 20 23:00 /proc/123/exe -> /usr/sbin/sshd`
        if let Some((lhs, rhs)) = trimmed.split_once(" -> ") {
            if let Some(proc_token) = lhs.split_whitespace().last() {
                if let Some(pid) = extract_pid_from_proc_exe(proc_token) {
                    let target = clean_symlink_target(rhs);
                    if !target.is_empty() {
                        map.insert(pid, target);
                    }
                }
            }
        }
    }
    map
}

fn extract_pid_from_proc_exe(path: &str) -> Option<u32> {
    let unquoted = path.trim_matches(|c| c == '\'' || c == '"' || c == '`');
    let rest = unquoted.strip_prefix("/proc/")?;
    let pid_str = rest.strip_suffix("/exe")?;
    pid_str.parse::<u32>().ok()
}

fn clean_symlink_target(rhs: &str) -> String {
    let t = rhs
        .trim()
        .trim_matches(|c| c == '\'' || c == '"' || c == '`');
    t.strip_suffix(" (deleted)").unwrap_or(t).trim().to_string()
}

pub fn parse_process_list_output(out: &str) -> Vec<ProcessDetail> {
    let (ps_part, exe_part) = if let Some(after_ps) = out.strip_prefix("===PS===\n") {
        if let Some((ps_s, exe_s)) = after_ps.split_once("\n===EXE===\n") {
            (ps_s, exe_s)
        } else {
            (after_ps, "")
        }
    } else if let Some((_, after_ps)) = out.split_once("===PS===\n") {
        if let Some((ps_s, exe_s)) = after_ps.split_once("\n===EXE===\n") {
            (ps_s, exe_s)
        } else {
            (after_ps, "")
        }
    } else {
        (out, "")
    };

    let exe_map = parse_exe_section(exe_part);
    let mut list = Vec::new();

    for line in ps_part.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("===EXE===") {
            continue;
        }
        // Columns: pid user rss pcpu stat args...
        let mut it = trimmed.split_whitespace();
        let Some(pid_s) = it.next() else { continue };
        let Ok(pid) = pid_s.parse::<u32>() else {
            continue;
        };
        let Some(user) = it.next() else { continue };
        let Some(rss_s) = it.next() else { continue };
        let Some(cpu_s) = it.next() else { continue };
        let Some(stat) = it.next() else { continue };

        // Preserve original spacing inside `args` by slicing after the 5th whitespace-delimited token
        let command = slice_after_nth_token(trimmed, 5).trim().to_string();
        if command.is_empty() {
            continue;
        }

        let mem_mb = (rss_s.parse::<f64>().unwrap_or(0.0) / 1024.0 * 10.0).round() / 10.0;
        let cpu_pct = cpu_s.parse::<f64>().unwrap_or(0.0);
        let exe_path = exe_map.get(&pid).cloned().unwrap_or_default();

        list.push(ProcessDetail {
            pid,
            user: user.to_string(),
            mem_mb,
            cpu_pct,
            state: stat.to_string(),
            exe_path,
            command,
        });
    }

    list
}

fn slice_after_nth_token(s: &str, n: usize) -> &str {
    let bytes = s.as_bytes();
    let mut i = 0;
    let mut count = 0;
    while i < bytes.len() && count < n {
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            return "";
        }
        while i < bytes.len() && !bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        count += 1;
    }
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    &s[i..]
}

pub async fn kill_process(
    manager: &SessionManager,
    session_id: &str,
    pid: u32,
    force: bool,
) -> Result<()> {
    let sig = if force { "-9" } else { "-15" };
    manager
        .exec_command(session_id, &format!("kill {sig} {pid}"))
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_process_list_stat_and_ls_fallbacks() {
        let sample = "===PS===\n  912 root      15360  2.5 Ss   /usr/sbin/sshd -D -o ListenAddress=0.0.0.0\n 2048 www-data 102400 18.4 Sl   nginx: worker process\n 3301 app       51200  0.3 S    /opt/app/server --port  8080\n===EXE===\n/proc/912/exe\t'/proc/912/exe' -> '/usr/sbin/sshd'\n/proc/2048/exe\t'/proc/2048/exe' -> '/usr/sbin/nginx (deleted)'\nlrwxrwxrwx 1 app app 0 Dec 20 23:40 /proc/3301/exe -> /opt/app/server\n";
        let list = parse_process_list_output(sample);
        assert_eq!(list.len(), 3);

        assert_eq!(list[0].pid, 912);
        assert_eq!(list[0].user, "root");
        assert_eq!(list[0].mem_mb, 15.0);
        assert_eq!(list[0].cpu_pct, 2.5);
        assert_eq!(list[0].state, "Ss");
        assert_eq!(list[0].exe_path, "/usr/sbin/sshd");
        assert_eq!(
            list[0].command,
            "/usr/sbin/sshd -D -o ListenAddress=0.0.0.0"
        );

        assert_eq!(list[1].pid, 2048);
        assert_eq!(list[1].exe_path, "/usr/sbin/nginx");

        assert_eq!(list[2].pid, 3301);
        assert_eq!(list[2].exe_path, "/opt/app/server");
        assert_eq!(list[2].command, "/opt/app/server --port  8080");
    }
}
