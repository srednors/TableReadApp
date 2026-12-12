mod audio;
mod oauth;
mod pdf;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use reqwest::{
    header::{HeaderMap, HeaderName, HeaderValue},
    Client, Method,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    io::ErrorKind,
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tokio::{fs, process::Command};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PlatformInfo {
    home_dir: String,
    downloads_dir: String,
    os_platform: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpResponsePayload {
    ok: bool,
    status: u16,
    body_text: String,
    retry_after: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExecCommandResult {
    ok: bool,
    stdout: String,
    stderr: String,
    timed_out: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileOptions {
    title: Option<String>,
    default_path: Option<String>,
    #[serde(default)]
    filters: Vec<FileFilter>,
}

#[derive(Deserialize)]
struct FileFilter {
    name: String,
    extensions: Vec<String>,
}

#[tauri::command]
fn platform_info(app: AppHandle) -> Result<PlatformInfo, String> {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .or_else(|_| {
            app.path()
                .home_dir()
                .map(|p| p.to_string_lossy().into_owned())
        })
        .map_err(|e| e.to_string())?;
    let downloads = app
        .path()
        .download_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| Path::new(&home).join("Downloads").to_string_lossy().into_owned());
    let os_platform = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        other => other,
    }
    .to_string();
    Ok(PlatformInfo {
        home_dir: home,
        downloads_dir: downloads,
        os_platform,
    })
}

#[tauri::command]
async fn fs_exists(path: String) -> bool {
    fs::metadata(&path).await.is_ok()
}

#[tauri::command]
async fn fs_read_text(path: String) -> Result<Option<String>, String> {
    match fs::read_to_string(&path).await {
        Ok(content) => Ok(Some(content)),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
async fn fs_read_base64(path: String) -> Result<Option<String>, String> {
    match fs::read(&path).await {
        Ok(bytes) => Ok(Some(BASE64.encode(bytes))),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
async fn fs_write_text(path: String, content: String) -> Result<(), String> {
    if let Some(parent) = Path::new(&path).parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| e.to_string())?;
    }
    fs::write(&path, content.as_bytes())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_write_base64(path: String, data_base64: String) -> Result<(), String> {
    if let Some(parent) = Path::new(&path).parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| e.to_string())?;
    }
    let bytes = BASE64.decode(data_base64).map_err(|e| e.to_string())?;
    fs::write(&path, bytes).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_atomic_write_base64(
    path: String,
    data_base64: String,
    overwrite: bool,
) -> Result<(), String> {
    let dest = Path::new(&path);
    let parent = dest
        .parent()
        .ok_or_else(|| "Invalid destination path.".to_string())?;
    fs::create_dir_all(parent)
        .await
        .map_err(|e| e.to_string())?;
    let bytes = BASE64.decode(data_base64).map_err(|e| e.to_string())?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let temp = parent.join(format!(".tableread-tmp-{nanos}-{}", std::process::id()));
    fs::write(&temp, bytes).await.map_err(|e| e.to_string())?;
    let res = if overwrite {
        fs::rename(&temp, dest).await
    } else {
        fs::hard_link(&temp, dest).await
    };
    let _ = fs::remove_file(&temp).await;
    res.map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_copy_file(src: String, dst: String) -> Result<(), String> {
    if let Some(parent) = Path::new(&dst).parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| e.to_string())?;
    }
    fs::copy(&src, &dst).await.map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_remove(path: String, recursive: bool) -> Result<(), String> {
    let meta = match fs::symlink_metadata(&path).await {
        Ok(m) => m,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(()),
        Err(err) => return Err(err.to_string()),
    };
    let res = if recursive && meta.is_dir() {
        fs::remove_dir_all(&path).await
    } else if meta.is_dir() {
        fs::remove_dir(&path).await
    } else {
        fs::remove_file(&path).await
    };
    match res {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
async fn fs_mkdir(path: String) -> Result<(), String> {
    fs::create_dir_all(&path).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn fs_stat_size(path: String) -> Result<Option<u64>, String> {
    match fs::metadata(&path).await {
        Ok(meta) if meta.is_file() => Ok(Some(meta.len())),
        Ok(_) => Ok(None),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
async fn fs_list_file_sizes(dir: String) -> Result<Vec<u64>, String> {
    let mut entries = match fs::read_dir(&dir).await {
        Ok(e) => e,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => return Err(err.to_string()),
    };
    let mut sizes = Vec::new();
    while let Some(entry) = entries.next_entry().await.map_err(|e| e.to_string())? {
        if let Ok(meta) = entry.metadata().await {
            sizes.push(meta.len());
        }
    }
    Ok(sizes)
}

#[tauri::command]
async fn fs_realpath(path: String) -> Result<String, String> {
    fs::canonicalize(&path)
        .await
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn http_request(
    client: State<'_, Client>,
    url: String,
    method: Option<String>,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
    timeout_ms: Option<u64>,
) -> Result<HttpResponsePayload, String> {
    let method_str = method.unwrap_or_else(|| "GET".to_string());
    let method = Method::from_bytes(method_str.as_bytes()).map_err(|e| e.to_string())?;
    let mut req = client.request(method, &url);

    if let Some(headers) = headers {
        let mut header_map = HeaderMap::new();
        for (k, v) in headers {
            let name = HeaderName::from_bytes(k.as_bytes()).map_err(|e| e.to_string())?;
            let val = HeaderValue::from_str(&v).map_err(|e| e.to_string())?;
            header_map.insert(name, val);
        }
        req = req.headers(header_map);
    }
    if let Some(body) = body {
        req = req.body(body);
    }
    if let Some(ms) = timeout_ms.filter(|&m| m > 0) {
        req = req.timeout(Duration::from_millis(ms));
    }

    let response = req.send().await.map_err(|err| {
        if err.is_timeout() {
            format!("TIMEOUT:{err}")
        } else {
            err.to_string()
        }
    })?;
    let status = response.status().as_u16();
    let ok = response.status().is_success();
    let retry_after = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let body_text = response.text().await.map_err(|err| {
        if err.is_timeout() {
            format!("TIMEOUT:{err}")
        } else {
            err.to_string()
        }
    })?;

    Ok(HttpResponsePayload {
        ok,
        status,
        body_text,
        retry_after,
    })
}

fn choose_file_blocking(
    app: &AppHandle,
    channel: &str,
    options: FileOptions,
) -> Result<Option<String>, String> {
    let mut dialog = app.dialog().file();
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    if let Some(title) = options.title {
        dialog = dialog.set_title(title);
    }
    if let Some(default_path) = options.default_path {
        let path = Path::new(&default_path);
        if let Some(directory) = path.parent() {
            dialog = dialog.set_directory(directory);
        }
        if let Some(name) = path.file_name().and_then(|name| name.to_str()) {
            dialog = dialog.set_file_name(name);
        }
    }
    for filter in options.filters {
        let extensions: Vec<_> = filter.extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter(filter.name, &extensions);
    }
    let selected = match channel {
        "save-dialog" => dialog.blocking_save_file(),
        "open-dialog" => dialog.blocking_pick_file(),
        _ => return Err("Unknown file dialog.".into()),
    };
    selected
        .map(|file| {
            file.into_path()
                .map(|path| path.to_string_lossy().into_owned())
                .map_err(|error| error.to_string())
        })
        .transpose()
}

#[tauri::command]
async fn dialog_choose_file(
    app: AppHandle,
    channel: String,
    options: FileOptions,
) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || choose_file_blocking(&app, &channel, options))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn shell_open_external(url: String) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|_| "Unsupported URL.".to_string())?;
    if !matches!(parsed.scheme(), "https" | "http") {
        return Err("Unsupported URL.".into());
    }
    let output = tokio::time::timeout(
        Duration::from_secs(10),
        Command::new("/usr/bin/open")
            .args(["--", &url])
            .kill_on_drop(true)
            .output(),
    )
    .await
    .map_err(|_| "Timed out opening URL.".to_string())?
    .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(())
    } else {
        Err("Could not open URL.".into())
    }
}

#[tauri::command]
async fn shell_show_in_folder(path: String) -> Result<(), String> {
    let _ = tokio::time::timeout(
        Duration::from_secs(10),
        Command::new("/usr/bin/open")
            .args(["-R", &path])
            .kill_on_drop(true)
            .output(),
    )
    .await;
    Ok(())
}

#[tauri::command]
async fn exec_command(
    program: String,
    args: Vec<String>,
    timeout_ms: u64,
) -> Result<ExecCommandResult, String> {
    let mut cmd = Command::new(&program);
    cmd.args(&args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    let timed = tokio::time::timeout(Duration::from_millis(timeout_ms), cmd.output()).await;
    match timed {
        Err(_) => Ok(ExecCommandResult {
            ok: false,
            stdout: String::new(),
            stderr: String::new(),
            timed_out: true,
        }),
        Ok(Err(err)) => Err(err.to_string()),
        Ok(Ok(output)) => Ok(ExecCommandResult {
            ok: output.status.success(),
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
            timed_out: false,
        }),
    }
}

fn main() {
    let http_client = Client::builder()
        .build()
        .expect("Could not create TableRead HTTP client");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(http_client)
        .manage(oauth::OAuthState::default())
        .setup(|app| {
            if std::env::var_os("TABLEREAD_TAURI_HEADLESS").is_some() {
                #[cfg(target_os = "macos")]
                app.set_activation_policy(tauri::ActivationPolicy::Prohibited);
            } else if let Some(window) = app.get_webview_window("main") {
                window.show()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            platform_info,
            fs_exists,
            fs_read_text,
            fs_read_base64,
            fs_write_text,
            fs_write_base64,
            fs_atomic_write_base64,
            fs_copy_file,
            fs_remove,
            fs_mkdir,
            fs_stat_size,
            fs_list_file_sizes,
            fs_realpath,
            http_request,
            dialog_choose_file,
            shell_open_external,
            shell_show_in_folder,
            exec_command,
            audio::audio_get_duration,
            audio::audio_export_wav,
            oauth::oauth_wait_callback,
            oauth::oauth_cancel_callback,
            pdf::pdf_render_fountain,
        ])
        .build(tauri::generate_context!())
        .expect("Could not create TableRead")
        .run(|_app, _event| {});
}
