mod models;
mod monitor;
mod platform;
mod ssh;
mod storage;
mod updater;

use models::{
    AppSettings, AppStateStore, ConnectionFolder, ConnectionProfile, LocalNetworkInterface,
    NetworkConnectionEntry, ProcessDetail, QuickCommand, QuickCommandGroup, RemoteCommandHistory,
    ServerMetrics, SftpListResult, SpeedTestProgress, SshDirScanReport, SystemInfoDetail,
    TabGroupItem, TracerouteReport, TransferEvent, UpdateCheckReport,
};
use monitor::metrics::MetricsSamplerState;
use monitor::speedtest::SpeedTestRegistry;
use parking_lot::Mutex;
use ssh::session::SessionManager;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

struct AppRuntime {
    store: Mutex<AppStateStore>,
    sessions: Arc<SessionManager>,
    metrics_sampler: Arc<MetricsSamplerState>,
    speedtests: Arc<SpeedTestRegistry>,
}

#[tauri::command]
fn get_app_state(runtime: State<'_, AppRuntime>) -> AppStateStore {
    runtime.store.lock().clone()
}

#[tauri::command]
fn save_connection(
    runtime: State<'_, AppRuntime>,
    profile: ConnectionProfile,
) -> Result<ConnectionProfile, String> {
    let mut store = runtime.store.lock();
    let saved = storage::upsert_connection(&mut store, profile);
    storage::save_store(&store).map_err(|e| e.to_string())?;
    Ok(saved)
}

#[tauri::command]
fn delete_connection(runtime: State<'_, AppRuntime>, id: String) -> Result<(), String> {
    let mut store = runtime.store.lock();
    store.connections.retain(|c| c.id != id);
    storage::save_store(&store).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_folder(
    runtime: State<'_, AppRuntime>,
    name: String,
    parent_id: Option<String>,
) -> Result<ConnectionFolder, String> {
    let mut store = runtime.store.lock();
    let folder = ConnectionFolder {
        id: Uuid::new_v4().to_string(),
        name,
        parent_id,
    };
    store.folders.push(folder.clone());
    storage::save_store(&store).map_err(|e| e.to_string())?;
    Ok(folder)
}

#[tauri::command]
fn save_quick_command(
    runtime: State<'_, AppRuntime>,
    mut cmd: QuickCommand,
) -> Result<QuickCommand, String> {
    let mut store = runtime.store.lock();
    if cmd.id.is_empty() {
        cmd.id = Uuid::new_v4().to_string();
    }
    if let Some(existing) = store.quick_commands.iter_mut().find(|c| c.id == cmd.id) {
        *existing = cmd.clone();
    } else {
        store.quick_commands.push(cmd.clone());
    }
    storage::save_store(&store).map_err(|e| e.to_string())?;
    Ok(cmd)
}

#[tauri::command]
fn create_command_group(
    runtime: State<'_, AppRuntime>,
    name: String,
) -> Result<QuickCommandGroup, String> {
    let mut store = runtime.store.lock();
    let group = QuickCommandGroup {
        id: Uuid::new_v4().to_string(),
        name,
    };
    store.command_groups.push(group.clone());
    storage::save_store(&store).map_err(|e| e.to_string())?;
    Ok(group)
}

#[tauri::command]
fn delete_folder(runtime: State<'_, AppRuntime>, id: String) -> Result<(), String> {
    let mut store = runtime.store.lock();
    store.folders.retain(|f| f.id != id);
    for conn in &mut store.connections {
        if conn.folder_id.as_deref() == Some(id.as_str()) {
            conn.folder_id = None;
        }
    }
    storage::save_store(&store).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_quick_command(runtime: State<'_, AppRuntime>, id: String) -> Result<(), String> {
    let mut store = runtime.store.lock();
    store.quick_commands.retain(|c| c.id != id);
    storage::save_store(&store).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_command_group(runtime: State<'_, AppRuntime>, id: String) -> Result<(), String> {
    let mut store = runtime.store.lock();
    store.command_groups.retain(|g| g.id != id);
    store.quick_commands.retain(|c| c.group_id != id);
    storage::save_store(&store).map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_recent_connections(runtime: State<'_, AppRuntime>) -> Result<(), String> {
    let mut store = runtime.store.lock();
    for conn in &mut store.connections {
        conn.last_connected_at = None;
    }
    storage::save_store(&store).map_err(|e| e.to_string())
}

#[tauri::command]
fn scan_ssh_dir(custom_dir: Option<String>) -> Result<SshDirScanReport, String> {
    ssh::import::scan_ssh_directory(custom_dir.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_ssh_connections(
    runtime: State<'_, AppRuntime>,
    profiles: Vec<ConnectionProfile>,
    target_folder_id: Option<String>,
    new_folder_name: Option<String>,
) -> Result<usize, String> {
    let mut store = runtime.store.lock();
    let folder_id = if let Some(name) = new_folder_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if let Some(existing) = store.folders.iter().find(|f| f.name == name) {
            Some(existing.id.clone())
        } else {
            let folder = ConnectionFolder {
                id: Uuid::new_v4().to_string(),
                name: name.to_string(),
                parent_id: None,
            };
            let id = folder.id.clone();
            store.folders.push(folder);
            Some(id)
        }
    } else {
        target_folder_id.filter(|s| !s.trim().is_empty())
    };

    let existing_sigs = ssh::import::existing_signature_map(&store.connections);
    let normalized = ssh::import::normalize_import_profiles(profiles, folder_id);
    let mut count = 0usize;
    for mut prof in normalized {
        let sig = (
            prof.host.to_ascii_lowercase(),
            prof.port,
            prof.username.clone(),
        );
        if let Some(existing_id) = existing_sigs.get(&sig) {
            prof.id = existing_id.clone();
        }
        storage::upsert_connection(&mut store, prof);
        count += 1;
    }
    storage::save_store(&store).map_err(|e| e.to_string())?;
    Ok(count)
}

#[tauri::command]
fn load_image_data_url(path: String) -> Result<String, String> {
    storage::load_image_data_url(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_local_folder(app: AppHandle, path: String) -> Result<(), String> {
    let expanded = storage::expand_tilde(&path);
    if !expanded.exists() {
        std::fs::create_dir_all(&expanded)
            .map_err(|e| format!("无法创建下载目录 {}: {e}", expanded.display()))?;
    }
    app.opener()
        .open_path(expanded.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("无法打开目录 {}: {e}", expanded.display()))
}

#[tauri::command]
fn set_ui_zoom(window: WebviewWindow, scale_pct: u16) -> Result<(), String> {
    let clamped = scale_pct.clamp(75, 200);
    let factor = (clamped as f64) / 100.0;
    window.set_zoom(factor).map_err(|e| e.to_string())
}

#[tauri::command]
fn update_settings(runtime: State<'_, AppRuntime>, settings: AppSettings) -> Result<(), String> {
    let mut store = runtime.store.lock();
    store.settings = Some(settings);
    storage::save_store(&store).map_err(|e| e.to_string())
}

#[tauri::command]
async fn ssh_connect(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    session_id: String,
    connection_id: String,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    let profile = {
        let mut store = runtime.store.lock();
        let conn = store
            .connections
            .iter_mut()
            .find(|c| c.id == connection_id)
            .ok_or_else(|| "找不到指定的连接配置".to_string())?;
        conn.last_connected_at = Some(chrono::Utc::now().to_rfc3339());
        let cloned = conn.clone();
        let _ = storage::save_store(&store);
        cloned
    };

    runtime
        .sessions
        .connect(app, session_id, profile, cols, rows)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn ssh_connect_ephemeral(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    session_id: String,
    mut profile: ConnectionProfile,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    profile.host = profile.host.trim().to_string();
    profile.username = profile.username.trim().to_string();
    if profile.host.is_empty() {
        return Err("请输入主机地址".to_string());
    }
    if profile.username.is_empty() {
        return Err("请输入用户名".to_string());
    }
    if profile.id.trim().is_empty() {
        profile.id = format!("temp-{}", uuid::Uuid::new_v4());
    }
    if profile.name.trim().is_empty() {
        profile.name = format!("{}@{}", profile.username, profile.host);
    }

    runtime
        .sessions
        .connect(app, session_id, profile, cols, rows)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn respond_host_key_verify(
    runtime: State<'_, AppRuntime>,
    request_id: String,
    action: String,
) -> Result<(), String> {
    runtime
        .sessions
        .respond_host_key(&request_id, action)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn ssh_disconnect(runtime: State<'_, AppRuntime>, session_id: String) -> Result<(), String> {
    runtime.metrics_sampler.remove_session(&session_id).await;
    runtime
        .sessions
        .disconnect(&session_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn ssh_write(
    runtime: State<'_, AppRuntime>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    runtime
        .sessions
        .write_stdin(&session_id, data.into_bytes())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn ssh_resize(
    runtime: State<'_, AppRuntime>,
    session_id: String,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    runtime
        .sessions
        .resize_pty(&session_id, cols, rows)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_remote_command_history(
    runtime: State<'_, AppRuntime>,
    session_id: String,
    limit: Option<usize>,
) -> Result<RemoteCommandHistory, String> {
    ssh::history::fetch_remote_history(&runtime.sessions, &session_id, limit.unwrap_or(200))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_server_metrics(
    runtime: State<'_, AppRuntime>,
    session_id: String,
) -> Result<ServerMetrics, String> {
    let opts = {
        let store = runtime.store.lock();
        if let Some(settings) = &store.settings {
            let di = &settings.display_items;
            monitor::metrics::MetricsProbeOptions {
                include_top_processes: di.show_sidebar && di.show_top_processes,
                include_gpu: di.show_sidebar && (di.show_gpu_util || di.show_gpu_vram),
                include_disks: di.show_sidebar && di.show_disks,
            }
        } else {
            monitor::metrics::MetricsProbeOptions::default()
        }
    };
    monitor::metrics::collect_metrics(
        &runtime.sessions,
        &runtime.metrics_sampler,
        &session_id,
        opts,
    )
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_system_info(
    runtime: State<'_, AppRuntime>,
    session_id: String,
) -> Result<SystemInfoDetail, String> {
    monitor::metrics::collect_system_info(&runtime.sessions, &session_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_processes(
    runtime: State<'_, AppRuntime>,
    session_id: String,
) -> Result<Vec<ProcessDetail>, String> {
    monitor::process::list_processes(&runtime.sessions, &session_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn kill_process(
    runtime: State<'_, AppRuntime>,
    session_id: String,
    pid: u32,
    force: bool,
) -> Result<(), String> {
    monitor::process::kill_process(&runtime.sessions, &session_id, pid, force)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_network_connections(
    runtime: State<'_, AppRuntime>,
    session_id: String,
) -> Result<Vec<NetworkConnectionEntry>, String> {
    monitor::network::list_network_connections(&runtime.sessions, &session_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_tab_groups(runtime: State<'_, AppRuntime>, groups: Vec<TabGroupItem>) -> Result<(), String> {
    let mut store = runtime.store.lock();
    store.tab_groups = groups;
    storage::save_store(&store).map_err(|e| e.to_string())
}

#[tauri::command]
async fn check_app_update() -> Result<UpdateCheckReport, String> {
    updater::check_for_updates().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_local_interfaces() -> Result<Vec<LocalNetworkInterface>, String> {
    monitor::traceroute::list_local_interfaces()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn run_traceroute(
    target_host: String,
    interface: Option<String>,
    elevated: Option<bool>,
) -> Result<TracerouteReport, String> {
    monitor::traceroute::run_traceroute(&target_host, interface, elevated.unwrap_or(false))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn run_speed_test(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    session_id: String,
    size_mb: u32,
) -> Result<SpeedTestProgress, String> {
    monitor::speedtest::run_speed_test(app, &runtime.sessions, &runtime.speedtests, &session_id, size_mb)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn cancel_speed_test(runtime: State<'_, AppRuntime>, session_id: String) -> Result<(), String> {
    runtime.speedtests.cancel(&session_id).await;
    Ok(())
}

#[tauri::command]
async fn sftp_list_dir(
    runtime: State<'_, AppRuntime>,
    session_id: String,
    path: Option<String>,
    resolve_symlink: Option<bool>,
) -> Result<SftpListResult, String> {
    ssh::sftp::list_directory(
        &runtime.sessions,
        &session_id,
        path,
        resolve_symlink.unwrap_or(false),
    )
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sftp_upload(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    session_id: String,
    local_path: String,
    remote_dir: String,
) -> Result<TransferEvent, String> {
    ssh::sftp::upload_file(app, &runtime.sessions, &session_id, &local_path, &remote_dir)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sftp_download(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    session_id: String,
    remote_path: String,
    local_dir: Option<String>,
) -> Result<TransferEvent, String> {
    let dir = local_dir.unwrap_or_else(|| {
        runtime
            .store
            .lock()
            .settings
            .as_ref()
            .map(|s| s.download_dir.clone())
            .unwrap_or_else(storage::default_download_dir)
    });
    ssh::sftp::download_file(app, &runtime.sessions, &session_id, &remote_path, &dir)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sftp_upload_packed(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    session_id: String,
    local_path: String,
    remote_dir: String,
    auto_extract: bool,
) -> Result<TransferEvent, String> {
    ssh::sftp::upload_packed(
        app,
        &runtime.sessions,
        &session_id,
        &local_path,
        &remote_dir,
        auto_extract,
    )
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sftp_download_packed(
    app: AppHandle,
    runtime: State<'_, AppRuntime>,
    session_id: String,
    remote_path: String,
    local_dir: Option<String>,
) -> Result<TransferEvent, String> {
    let dir = local_dir.unwrap_or_else(|| {
        runtime
            .store
            .lock()
            .settings
            .as_ref()
            .map(|s| s.download_dir.clone())
            .unwrap_or_else(storage::default_download_dir)
    });
    ssh::sftp::download_packed(app, &runtime.sessions, &session_id, &remote_path, &dir)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn read_clipboard_text(app: AppHandle) -> Result<String, String> {
    platform::read_system_clipboard(&app).await
}

#[tauri::command]
async fn write_clipboard_text(app: AppHandle, text: String) -> Result<(), String> {
    platform::write_system_clipboard(&app, text).await
}

#[tauri::command]
async fn sftp_file_action(
    runtime: State<'_, AppRuntime>,
    session_id: String,
    action: String,
    path: String,
    arg: Option<String>,
) -> Result<(), String> {
    ssh::sftp::remote_file_action(&runtime.sessions, &session_id, &action, &path, arg.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let runtime = AppRuntime {
        store: Mutex::new(storage::load_store()),
        sessions: Arc::new(SessionManager::default()),
        metrics_sampler: Arc::new(MetricsSamplerState::default()),
        speedtests: Arc::new(SpeedTestRegistry::default()),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(runtime)
        .setup(|app| {
            let scale_pct = app
                .state::<AppRuntime>()
                .store
                .lock()
                .settings
                .as_ref()
                .map(|s| s.ui_scale_pct)
                .unwrap_or(100)
                .clamp(75, 200);
            if scale_pct != 100 {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.set_zoom((scale_pct as f64) / 100.0);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_state,
            save_connection,
            delete_connection,
            create_folder,
            delete_folder,
            save_quick_command,
            delete_quick_command,
            create_command_group,
            delete_command_group,
            clear_recent_connections,
            scan_ssh_dir,
            import_ssh_connections,
            load_image_data_url,
            open_local_folder,
            set_ui_zoom,
            read_clipboard_text,
            write_clipboard_text,
            update_settings,
            save_tab_groups,
            check_app_update,
            ssh_connect,
            ssh_connect_ephemeral,
            respond_host_key_verify,
            ssh_disconnect,
            ssh_write,
            ssh_resize,
            get_remote_command_history,
            get_server_metrics,
            get_system_info,
            list_processes,
            kill_process,
            list_network_connections,
            list_local_interfaces,
            run_traceroute,
            run_speed_test,
            cancel_speed_test,
            sftp_list_dir,
            sftp_upload,
            sftp_download,
            sftp_upload_packed,
            sftp_download_packed,
            sftp_file_action,
        ])
        .run(tauri::generate_context!())
        .expect("error while running RainShell");
}
