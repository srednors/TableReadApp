use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

type Reply = Result<Value, String>;

struct Backend {
    process: Mutex<Child>,
    input: Mutex<Option<ChildStdin>>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Reply>>>,
    sequence: AtomicU64,
}

impl Backend {
    fn start(app: AppHandle) -> Result<Arc<Self>, Box<dyn std::error::Error>> {
        let executable = std::env::current_exe()?;
        let node = executable.with_file_name("node");
        let script = app.path().resource_dir()?.join("backend.cjs");
        let mut process = Command::new(node)
            .arg(script)
            .env_remove("NODE_OPTIONS")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()?;
        let input = process.stdin.take();
        let output = process.stdout.take().ok_or("Missing backend output")?;
        let backend = Arc::new(Self {
            process: Mutex::new(process),
            input: Mutex::new(input),
            pending: Mutex::new(HashMap::new()),
            sequence: AtomicU64::new(1),
        });
        let reader = Arc::clone(&backend);
        std::thread::spawn(move || {
            for line in BufReader::new(output).lines() {
                let Ok(line) = line else { break };
                match serde_json::from_str::<BackendMessage>(&line) {
                    Ok(BackendMessage::Reply { id, result, error }) => {
                        if let Some(reply) = reader.pending.lock().unwrap().remove(&id) {
                            let _ = reply.send(error.map_or(Ok(result), Err));
                        }
                    }
                    Ok(BackendMessage::Event { channel, payload }) => {
                        let _ = app.emit_to(
                            "main",
                            "tableread-event",
                            json!({ "channel": channel, "payload": payload }),
                        );
                    }
                    Ok(BackendMessage::HostCall {
                        id,
                        channel,
                        options,
                    }) => {
                        let app = app.clone();
                        let reader = Arc::clone(&reader);
                        std::thread::spawn(move || {
                            let response = match choose_file(&app, &channel, options) {
                                Ok(path) => json!({"kind":"host-reply", "id":id, "result":path}),
                                Err(error) => json!({"kind":"host-reply", "id":id, "error":error}),
                            };
                            let _ = reader.send(&response);
                        });
                    }
                    Err(error) => eprintln!("Invalid TableRead backend message: {error}"),
                }
            }
            reader.disconnect();
            let _ = reader.process.lock().unwrap().wait();
        });
        Ok(backend)
    }

    fn send(&self, value: &Value) -> Result<(), String> {
        let mut line = serde_json::to_vec(value).map_err(|error| error.to_string())?;
        line.push(b'\n');
        self.input
            .lock()
            .unwrap()
            .as_mut()
            .ok_or_else(|| "The TableRead backend has stopped.".to_string())?
            .write_all(&line)
            .map_err(|error| format!("Could not reach the TableRead backend: {error}"))
    }

    fn disconnect(&self) {
        self.input.lock().unwrap().take();
        for (_, reply) in self.pending.lock().unwrap().drain() {
            let _ = reply.send(Err("The TableRead backend connection closed.".into()));
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
enum BackendMessage {
    Reply {
        id: u64,
        #[serde(default)]
        result: Value,
        error: Option<String>,
    },
    Event {
        channel: String,
        #[serde(default)]
        payload: Value,
    },
    HostCall {
        id: u64,
        channel: String,
        options: FileOptions,
    },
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

fn choose_file(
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
async fn desktop_call(state: State<'_, Arc<Backend>>, channel: String, args: Vec<Value>) -> Reply {
    let id = state.sequence.fetch_add(1, Ordering::Relaxed);
    let (reply, response) = oneshot::channel();
    state.pending.lock().unwrap().insert(id, reply);
    if let Err(error) = state.send(&json!({"kind":"call","id":id,"channel":channel,"args":args})) {
        state.pending.lock().unwrap().remove(&id);
        return Err(error);
    }
    match tokio::time::timeout(Duration::from_secs(900), response).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err("The TableRead backend connection closed.".into()),
        Err(_) => {
            state.pending.lock().unwrap().remove(&id);
            Err("The TableRead backend request timed out.".into())
        }
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            app.manage(Backend::start(app.handle().clone())?);
            if std::env::var_os("TABLEREAD_TAURI_HEADLESS").is_some() {
                #[cfg(target_os = "macos")]
                app.set_activation_policy(tauri::ActivationPolicy::Prohibited);
            } else if let Some(window) = app.get_webview_window("main") {
                window.show()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![desktop_call])
        .build(tauri::generate_context!())
        .expect("Could not create TableRead")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                if let Some(backend) = app.try_state::<Arc<Backend>>() {
                    backend.disconnect();
                }
            }
        });
}
