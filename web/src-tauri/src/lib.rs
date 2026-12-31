mod transport;
mod update_policy;
mod update_tls;
pub mod reminders;
mod exports;

use serde::Serialize;
use tauri::{Manager, State};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;
use transport::{DesktopConfig, DesktopState, NativeRequest, NativeResponse};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopInfo {
    version: String,
    server_url: String,
    updates_enabled: bool,
    update_channel: String,
}

#[derive(Default)]
struct PreparedUpdate { update: Option<Update>, bytes: Option<Vec<u8>> }
struct PendingUpdate(Mutex<PreparedUpdate>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo { version: String, notes: Option<String>, mandatory: bool, minimum_version: String }

#[tauri::command]
async fn desktop_check_update(app: tauri::AppHandle, pending: State<'_, PendingUpdate>) -> Result<Option<UpdateInfo>, String> {
    if !updates_enabled() { return Err("当前安装包尚未配置签名更新源。".into()); }
    let endpoint = url::Url::parse(option_env!("PLAN_DESKTOP_UPDATE_URL").unwrap()).map_err(|_| "更新源地址无效。")?;
    if endpoint.scheme() != "https" || !endpoint.username().is_empty() || endpoint.password().is_some() || endpoint.fragment().is_some() { return Err("更新源必须使用无凭据的 HTTPS 地址。".into()); }
    let certificate = update_tls::test_certificate()?;
    if certificate.is_some() { update_tls::validate_lab_url(&endpoint)?; }
    let lab = certificate.is_some();
    let update = app.updater_builder().endpoints(vec![endpoint]).map_err(|error| error.to_string())?
        .configure_client(move |client| update_tls::client(client, certificate.clone()))
        .timeout(std::time::Duration::from_secs(20)).build().map_err(|error| error.to_string())?
        .check().await.map_err(|error| format!("更新检查失败：{}", update_tls::error_details(&error)))?;
    let info = if let Some(value) = update.as_ref() {
        if value.download_url.scheme() != "https" || !value.download_url.username().is_empty() || value.download_url.password().is_some() { return Err("安装包必须使用无凭据的 HTTPS 地址。".into()); }
        if lab { update_tls::validate_lab_url(&value.download_url)?; }
        let minimum = match value.raw_json.get("minimumSupportedVersion") {
            None => "0.0.0",
            Some(value) => value.as_str().ok_or("最低支持版本格式无效。")?,
        };
        let mandatory = update_policy::mandatory(&app.package_info().version.to_string(), &value.version, minimum)?;
        Some(UpdateInfo { version: value.version.clone(), notes: value.body.clone(), mandatory, minimum_version: minimum.into() })
    } else { None };
    *pending.0.lock().await = PreparedUpdate { update, bytes: None };
    Ok(info)
}

#[tauri::command]
async fn desktop_download_update(pending: State<'_, PendingUpdate>) -> Result<(), String> {
    let mut prepared = pending.0.lock().await;
    let update = prepared.update.as_ref().ok_or("请先检查新版本。")?;
    prepared.bytes = Some(update.download(|_, _| {}, || {}).await.map_err(|error| format!("下载或签名校验失败：{}", update_tls::error_details(&error)))?);
    Ok(())
}

#[tauri::command]
async fn desktop_install_update(pending: State<'_, PendingUpdate>) -> Result<(), String> {
    let prepared = pending.0.lock().await;
    let update = prepared.update.as_ref().ok_or("请先检查新版本。")?;
    let bytes = prepared.bytes.as_ref().ok_or("请先下载并校验更新包。")?;
    update.install(bytes).map_err(|error| format!("安装失败，更新包仍可重试：{error}"))
}

#[tauri::command]
async fn desktop_info(app: tauri::AppHandle, state: State<'_, Mutex<DesktopState>>) -> Result<DesktopInfo, String> {
    Ok(DesktopInfo { version: app.package_info().version.to_string(), server_url: state.lock().await.config().server_url, updates_enabled: updates_enabled(), update_channel: option_env!("PLAN_DESKTOP_UPDATE_URL").unwrap_or("").into() })
}

#[tauri::command]
async fn desktop_save_server(server_url: String, state: State<'_, Mutex<DesktopState>>) -> Result<DesktopConfig, String> {
    reminders::clear()?;
    state.lock().await.save_server(&server_url)
}

#[tauri::command]
async fn desktop_probe(server_url: String) -> Result<String, String> { transport::probe(&server_url).await }

#[tauri::command]
async fn clear_native_session(state: State<'_, Mutex<DesktopState>>) -> Result<(), String> { reminders::clear()?; state.lock().await.clear_session() }

#[tauri::command]
fn reminder_status()->reminders::Status{reminders::status()}
#[tauri::command]
fn ai_result_notification(window:tauri::WebviewWindow,turn_id:String,state:String)->Result<bool,String>{
    if !window.is_minimized().map_err(|_|"无法读取 Windows 窗口状态。".to_string())? {
        return Ok(false);
    }
    reminders::show_ai_result(&turn_id,&state)
}
#[tauri::command]
fn ai_result_clear(turn_id:String){reminders::clear_ai_result(&turn_id);}
#[tauri::command]
fn reminder_clear()->Result<(),String>{reminders::clear()}
#[tauri::command]
fn reminder_refresh()->Result<(),String>{reminders::refresh()}
#[tauri::command]
async fn reminder_enable(owner:String,registration:reminders::Registration,state:State<'_,Mutex<DesktopState>>)->Result<reminders::Status,String>{let server=state.lock().await.server.to_string();reminders::install(&server,owner,registration)}

#[tauri::command]
async fn desktop_request(request: NativeRequest, state: State<'_, Mutex<DesktopState>>) -> Result<NativeResponse, String> {
    state.lock().await.request(request).await
}

#[tauri::command]
fn desktop_open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let target = url::Url::parse(&url).map_err(|_| "链接格式无效。")?;
    if !matches!(target.scheme(), "http" | "https") || !target.username().is_empty() || target.password().is_some() { return Err("仅支持打开网页链接。".into()); }
    app.opener().open_url(target.as_str(), None::<&str>).map_err(|_| "无法打开系统浏览器。".into())
}

fn updates_enabled() -> bool {
    option_env!("PLAN_DESKTOP_UPDATE_URL").is_some_and(|value| !value.trim().is_empty()) && option_env!("PLAN_DESKTOP_UPDATE_PUBKEY").is_some_and(|value| !value.trim().is_empty())
}

#[tauri::command]
async fn desktop_save_file(window: tauri::WebviewWindow, file_name: String, body: String) -> Result<bool, String> {
    #[cfg(windows)] {
        let owner = window.hwnd().map_err(|_| "无法读取导出窗口。")?.0 as isize;
        let (send, receive) = tokio::sync::oneshot::channel();
        std::thread::Builder::new().name("plan-export-save-as".into()).spawn(move || {
            let _ = send.send(exports::save_as(owner, file_name, body));
        }).map_err(|_| "无法打开保存窗口。")?;
        receive.await.map_err(|_| "保存窗口异常结束，请重试。")?
    }
    #[cfg(not(windows))] { let _=(window,file_name,body); Err("当前平台尚未提供原生另存为。".into()) }
}

pub fn run() {
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());
    if updates_enabled() {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().pubkey(option_env!("PLAN_DESKTOP_UPDATE_PUBKEY").unwrap()).build());
    }
    builder.setup(|app| {
        #[cfg(feature = "updater-probe")]
        if app.config().identifier != "cn.zijun701.plan.desktop.updateprobe"
            || !updates_enabled() || update_tls::test_certificate()?.is_none() {
            return Err("Update probe requires isolated identity and signed local HTTPS updates.".into());
        }
        let path = app.path().app_config_dir()?.join("desktop.json");
        app.manage(Mutex::new(DesktopState::load(path).map_err(std::io::Error::other)?));
        app.manage(PendingUpdate(Mutex::new(PreparedUpdate::default())));
        let window = tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
            .on_navigation(|url| {
                (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
                    || (matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost"))
                    || (cfg!(debug_assertions) && url.host_str() == Some("localhost") && url.port() == Some(43128))
            });
        #[cfg(feature = "native-regression")]
        let window = {
            if !cfg!(debug_assertions) || app.config().identifier != "cn.zijun701.plan.desktop.regression" {
                return Err("Regression debugging requires a debug build with the isolated identifier.".into());
            }
            window.data_directory(app.path().app_config_dir()?.join("webview"))
                .additional_browser_args("--remote-debugging-port=43135 --remote-debugging-address=127.0.0.1")
        };
        window.build()?;
        Ok(())
    }).invoke_handler(tauri::generate_handler![desktop_info, desktop_save_server, desktop_probe, desktop_request, desktop_open_url, desktop_save_file, desktop_check_update, desktop_download_update, desktop_install_update, clear_native_session, reminder_status, reminder_clear, reminder_refresh, reminder_enable, ai_result_notification, ai_result_clear])
      .run(tauri::generate_context!())
      .expect("无法启动计划舱桌面客户端");
}
