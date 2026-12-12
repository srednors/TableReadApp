use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use serde::Serialize;
use std::{
    io::ErrorKind,
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{fs, process::Command};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfRenderResult {
    pub pdf_base64: String,
    pub stdout: String,
}

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    async fn create() -> Result<Self, String> {
        let base = std::env::temp_dir();
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let pid = std::process::id();
        for attempt in 0..16u32 {
            let candidate = base.join(format!("tableread-fountain-{nanos}-{pid}-{attempt}"));
            match fs::create_dir(&candidate).await {
                Ok(()) => return Ok(Self { path: candidate }),
                Err(err) if err.kind() == ErrorKind::AlreadyExists => continue,
                Err(err) => return Err(err.to_string()),
            }
        }
        Err("Could not create temporary PDF directory.".into())
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_default()
}

fn resolve_afterwriting_candidate() -> Result<PathBuf, String> {
    let home = home_dir();
    let candidates = [
        PathBuf::from("/usr/local/lib/node_modules/afterwriting/awc.js"),
        PathBuf::from("/opt/homebrew/lib/node_modules/afterwriting/awc.js"),
        PathBuf::from("/usr/local/bin/afterwriting"),
        PathBuf::from("/opt/homebrew/bin/afterwriting"),
        home.join(".local/lib/node_modules/afterwriting/awc.js"),
        home.join(".local/bin/afterwriting"),
    ];
    for candidate in candidates {
        if candidate.exists() {
            return Ok(std::fs::canonicalize(&candidate).unwrap_or(candidate));
        }
    }
    Err("Could not find afterwriting CLI. Install it for your user account with `npm install --global --prefix ~/.local afterwriting`.".into())
}

fn find_system_node() -> Option<PathBuf> {
    let home = home_dir();
    let direct = [
        PathBuf::from("/opt/homebrew/bin/node"),
        PathBuf::from("/usr/local/bin/node"),
        home.join(".local/bin/node"),
        home.join(".volta/bin/node"),
    ];
    for path in direct {
        if path.is_file() {
            return Some(path);
        }
    }
    if let Some(path_env) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_env) {
            let candidate = dir.join("node");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    let nvm_dir = home.join(".nvm/versions/node");
    if let Ok(entries) = std::fs::read_dir(nvm_dir) {
        let mut versions: Vec<PathBuf> = entries
            .filter_map(|e| e.ok().map(|entry| entry.path().join("bin/node")))
            .filter(|p| p.is_file())
            .collect();
        versions.sort();
        if let Some(latest) = versions.pop() {
            return Some(latest);
        }
    }
    None
}

fn augmented_path() -> String {
    let home = home_dir();
    let mut parts = vec![
        "/opt/homebrew/bin".to_string(),
        "/usr/local/bin".to_string(),
        home.join(".local/bin").to_string_lossy().into_owned(),
    ];
    if let Some(existing) = std::env::var_os("PATH") {
        parts.push(existing.to_string_lossy().into_owned());
    }
    parts.join(":")
}

#[tauri::command]
pub async fn pdf_render_fountain(
    fountain_text: String,
    config_json: String,
    preload_js_template: Option<String>,
    layout_confirmation: Option<String>,
) -> Result<PdfRenderResult, String> {
    let temp = TempDirGuard::create().await?;
    let source_path = temp.path.join("screenplay.txt");
    let config_path = temp.path.join("afterwriting_config.json");
    let rendered_path = temp.path.join("screenplay.pdf");

    fs::write(&source_path, fountain_text.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    fs::write(&config_path, config_json.as_bytes())
        .await
        .map_err(|e| e.to_string())?;

    let resolved = resolve_afterwriting_candidate()?;
    let is_js = resolved.extension().and_then(|e| e.to_str()) == Some("js");

    let (exec_path, mut args_prefix, entry): (PathBuf, Vec<String>, Option<String>) = if is_js {
        let node = find_system_node().ok_or_else(|| {
            "Node.js is required to run the afterwriting PDF CLI. Install Node.js or Homebrew node and try again.".to_string()
        })?;
        let resolved_str = resolved.to_string_lossy().into_owned();
        (node, vec![resolved_str.clone()], Some(resolved_str))
    } else {
        (resolved, Vec::new(), None)
    };

    let mut node_options = std::env::var("NODE_OPTIONS").ok();
    if let Some(template) = preload_js_template {
        let preload_path = temp.path.join("align-title-emails.cjs");
        let entry_literal = serde_json::to_string(&entry).map_err(|e| e.to_string())?;
        let preload_source = template.replace("__CLI_ENTRY__", &entry_literal);
        fs::write(&preload_path, preload_source.as_bytes())
            .await
            .map_err(|e| e.to_string())?;
        let preload_str = preload_path.to_string_lossy().into_owned();
        if entry.is_some() {
            args_prefix.insert(0, preload_str);
            args_prefix.insert(0, "--require".to_string());
        } else {
            let quoted = serde_json::to_string(&preload_str).map_err(|e| e.to_string())?;
            let opt = format!("--require={quoted}");
            node_options = Some(match node_options {
                Some(prev) if !prev.trim().is_empty() => format!("{prev} {opt}"),
                _ => opt,
            });
        }
    }

    let mut cmd = Command::new(&exec_path);
    cmd.args(&args_prefix)
        .args([
            "--overwrite",
            "--source",
            &source_path.to_string_lossy(),
            "--pdf",
            &rendered_path.to_string_lossy(),
            "--config",
            &config_path.to_string_lossy(),
        ])
        .env("PATH", augmented_path())
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);

    if let Some(opts) = node_options {
        cmd.env("NODE_OPTIONS", opts);
    }

    let output = tokio::time::timeout(Duration::from_secs(30), cmd.output())
        .await
        .map_err(|_| "afterwriting PDF generation failed: Process timed out.".to_string())?
        .map_err(|e| format!("afterwriting PDF generation failed: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let details = if !stderr.trim().is_empty() {
            stderr.trim().to_string()
        } else if !stdout.trim().is_empty() {
            stdout.trim().to_string()
        } else {
            format!("Exit code {:?}", output.status.code())
        };
        return Err(format!("afterwriting PDF generation failed: {details}"));
    }

    let meta = fs::metadata(&rendered_path).await.map_err(|_| {
        "afterwriting completed without producing a non-empty PDF file.".to_string()
    })?;
    if meta.len() == 0 {
        return Err("afterwriting completed without producing a non-empty PDF file.".into());
    }

    if let Some(expected) = layout_confirmation.filter(|s| !s.is_empty()) {
        if !stdout.contains(&expected) {
            return Err("afterwriting did not render every title-page email contact.".into());
        }
    }

    let bytes = fs::read(&rendered_path).await.map_err(|e| e.to_string())?;
    Ok(PdfRenderResult {
        pdf_base64: BASE64.encode(bytes),
        stdout,
    })
}
