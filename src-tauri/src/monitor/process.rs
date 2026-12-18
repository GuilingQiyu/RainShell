use crate::models::ProcessDetail;
use crate::ssh::session::SessionManager;
use anyhow::Result;

pub async fn list_processes(manager: &SessionManager, session_id: &str) -> Result<Vec<ProcessDetail>> {
    let cmd = r#"ps -eo pid=,user=,rss=,pcpu=,stat=,args= --sort=-pcpu | head -n 120 | while read -r pid user rss cpu stat args; do
  exe=$(readlink -f "/proc/$pid/exe" 2>/dev/null || echo "")
  printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\n" "$pid" "$user" "$rss" "$cpu" "$stat" "$exe" "$args"
done"#;
    let out = manager.exec_command(session_id, cmd).await?;
    let mut list = Vec::new();
    for line in out.lines() {
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 7 {
            continue;
        }
        let Ok(pid) = cols[0].trim().parse::<u32>() else {
            continue;
        };
        let mem_mb = (cols[2].trim().parse::<f64>().unwrap_or(0.0) / 1024.0 * 10.0).round() / 10.0;
        let cpu_pct = cols[3].trim().parse::<f64>().unwrap_or(0.0);
        list.push(ProcessDetail {
            pid,
            user: cols[1].trim().to_string(),
            mem_mb,
            cpu_pct,
            state: cols[4].trim().to_string(),
            exe_path: cols[5].trim().to_string(),
            command: cols[6].trim().to_string(),
        });
    }
    Ok(list)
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
