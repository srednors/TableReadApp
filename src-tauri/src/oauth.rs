use serde::Serialize;
use std::{process::Command, sync::Mutex, time::Duration};
use tauri::State;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::{TcpListener, TcpStream},
    sync::oneshot,
};
use url::Url;

#[derive(Default)]
pub struct OAuthState {
    cancel: Mutex<Option<oneshot::Sender<()>>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthCallbackResult {
    pub code: Option<String>,
    pub error: Option<String>,
    pub timed_out: bool,
    pub canceled: bool,
}

fn escape_html(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn parse_request_path(request_line: &str) -> Option<&str> {
    let mut parts = request_line.split_whitespace();
    let _method = parts.next()?;
    let target = parts.next()?;
    Some(target)
}

async fn write_http_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &str) {
    let bytes = body.as_bytes();
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        bytes.len()
    );
    let _ = stream.write_all(header.as_bytes()).await;
    if !bytes.is_empty() {
        let _ = stream.write_all(bytes).await;
    }
    let _ = stream.flush().await;
    let _ = stream.shutdown().await;
}

async fn handle_connection(mut stream: TcpStream, port: u16) -> Option<OAuthCallbackResult> {
    let mut reader = BufReader::new(&mut stream);
    let mut request_line = String::new();
    let bytes = tokio::time::timeout(Duration::from_secs(5), reader.read_line(&mut request_line))
        .await
        .ok()?
        .ok()?;
    if bytes == 0 {
        return None;
    }
    let path = parse_request_path(&request_line)?.to_string();
    if !path.starts_with("/oauth2callback") && !path.starts_with("/?code=") {
        write_http_response(&mut stream, "404 Not Found", "text/plain; charset=utf-8", "").await;
        return None;
    }

    let parsed = Url::parse(&format!("http://localhost:{port}{path}")).ok()?;
    let code = parsed
        .query_pairs()
        .find(|(k, _)| k == "code")
        .map(|(_, v)| v.into_owned());
    let error_param = parsed
        .query_pairs()
        .find(|(k, _)| k == "error")
        .map(|(_, v)| v.into_owned());

    if let Some(error_param) = error_param {
        let escaped = escape_html(&error_param);
        let html = format!(
            "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>TableRead - Authorization Error</title></head><body style=\"font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#121316;color:#f87171;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;\"><div style=\"background:#1c1d22;border:1px solid #7f1d1d;border-radius:12px;padding:32px;text-align:center;max-width:420px;\"><h2 style=\"margin:0 0 8px 0;font-size:16px;font-weight:600;color:#fca5a5;\">Authorization denied</h2><p style=\"margin:0;font-size:13px;color:#94a3b8;\">{escaped}</p></div></body></html>"
        );
        write_http_response(&mut stream, "200 OK", "text/html; charset=utf-8", &html).await;
        return Some(OAuthCallbackResult {
            code: None,
            error: Some(format!("Google authorization denied: {error_param}")),
            timed_out: false,
            canceled: false,
        });
    }

    let Some(code) = code.filter(|c| !c.is_empty()) else {
        let html = "<h1 style=\"font-size:16px;color:#333;\">Authorization failed: No code received.</h1>";
        write_http_response(&mut stream, "400 Bad Request", "text/html; charset=utf-8", html).await;
        return Some(OAuthCallbackResult {
            code: None,
            error: Some("No authorization code returned".into()),
            timed_out: false,
            canceled: false,
        });
    };

    let html = "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>TableRead - Connected</title></head><body style=\"font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#121316;color:#f1f5f9;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;\"><div style=\"background:#1c1d22;border:1px solid #2d2e35;border-radius:12px;padding:36px;text-align:center;max-width:400px;box-shadow:0 12px 32px rgba(0,0,0,0.5);\"><h2 style=\"margin:0 0 12px 0;font-size:17px;font-weight:600;color:#ffffff;\">Authentication complete</h2><p style=\"margin:0;color:#94a3b8;font-size:13px;line-height:1.5;\">You can close this tab and return to <strong>TableRead</strong>. Your Google Drive screenplays are now ready.</p></div></body></html>";
    write_http_response(&mut stream, "200 OK", "text/html; charset=utf-8", html).await;
    Some(OAuthCallbackResult {
        code: Some(code),
        error: None,
        timed_out: false,
        canceled: false,
    })
}

#[tauri::command]
pub async fn oauth_wait_callback(
    state: State<'_, OAuthState>,
    port: u16,
    auth_url: String,
    timeout_ms: u64,
) -> Result<OAuthCallbackResult, String> {
    let parsed_url = Url::parse(&auth_url).map_err(|_| "Unsupported URL.".to_string())?;
    if !matches!(parsed_url.scheme(), "https" | "http") {
        return Err("Unsupported URL.".into());
    }

    let (tx, mut rx) = oneshot::channel();
    let had_previous = {
        let mut guard = state.cancel.lock().unwrap();
        let prev = guard.replace(tx);
        if let Some(prev_tx) = prev {
            let _ = prev_tx.send(());
            true
        } else {
            false
        }
    };
    if had_previous {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    let mut listener = None;
    let mut last_err = None;
    for _ in 0..5 {
        match TcpListener::bind(("127.0.0.1", port)).await {
            Ok(l) => {
                listener = Some(l);
                break;
            }
            Err(err) => {
                last_err = Some(err);
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        }
    }
    let listener = match listener {
        Some(l) => l,
        None => {
            return Err(format!(
                "Auth server error: {}",
                last_err.map(|e| e.to_string()).unwrap_or_default()
            ));
        }
    };

    let _ = Command::new("/usr/bin/open")
        .args(["--", &auth_url])
        .spawn();

    let deadline = tokio::time::sleep(Duration::from_millis(timeout_ms));
    tokio::pin!(deadline);

    let result = loop {
        tokio::select! {
            _ = &mut deadline => {
                break Ok(OAuthCallbackResult {
                    code: None,
                    error: Some("Authentication timed out. Please try again.".into()),
                    timed_out: true,
                    canceled: false,
                });
            }
            _ = &mut rx => {
                break Ok(OAuthCallbackResult {
                    code: None,
                    error: Some("Authentication was canceled.".into()),
                    timed_out: false,
                    canceled: true,
                });
            }
            accepted = listener.accept() => {
                match accepted {
                    Ok((stream, _)) => {
                        if let Some(callback) = handle_connection(stream, port).await {
                            break Ok(callback);
                        }
                    }
                    Err(err) => {
                        break Err(format!("Auth server error: {err}"));
                    }
                }
            }
        }
    };

    state.cancel.lock().unwrap().take();
    result
}

#[tauri::command]
pub async fn oauth_cancel_callback(state: State<'_, OAuthState>) -> Result<(), String> {
    if let Some(tx) = state.cancel.lock().unwrap().take() {
        let _ = tx.send(());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_request_line_and_escapes_html() {
        assert_eq!(
            parse_request_path("GET /oauth2callback?code=abc123 HTTP/1.1\r\n"),
            Some("/oauth2callback?code=abc123")
        );
        assert_eq!(
            escape_html("<script>&\"'"),
            "&lt;script&gt;&amp;&quot;&#39;"
        );
    }
}
