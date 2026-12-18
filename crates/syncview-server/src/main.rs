mod embedded;
mod items_game;
mod routes;
mod state;
mod update;

use axum::http::{header, HeaderValue, Method};
use axum::Router;
#[cfg(not(any(not(debug_assertions), feature = "embed-web")))]
use open as _;
use state::AppState;
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;
use tracing::{info, warn};
use tracing_subscriber::EnvFilter;

pub(crate) fn is_allowed_localhost_origin(origin: &str) -> bool {
    let Some((scheme, rest)) = origin.split_once("://") else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return false;
    }

    let (host, port_opt) = match rest.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (rest, None),
    };

    if !host.eq_ignore_ascii_case("localhost") && host != "127.0.0.1" {
        return false;
    }

    match port_opt {
        None => true,
        Some(port) => {
            !port.is_empty()
                && port.bytes().all(|b| b.is_ascii_digit())
                && port.parse::<u16>().is_ok_and(|p| p > 0)
        }
    }
}

fn localhost_cors_layer() -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
            origin.to_str().is_ok_and(is_allowed_localhost_origin)
        }))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([header::CONTENT_TYPE, header::ACCEPT])
}

async fn shutdown_signal() {
    match tokio::signal::ctrl_c().await {
        Ok(()) => {
            info!("Ctrl+C received — shutting down JumpLab Local Server...");
        }
        Err(err) => {
            warn!("Failed to listen for Ctrl+C shutdown signal: {err}");
        }
    }
}

#[cfg(any(not(debug_assertions), feature = "embed-web"))]
fn open_in_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        // 1. Native Windows ShellExecute via url.dll — reliably opens & focuses
        //    Microsoft Edge (including Startup Boost), Chrome, and Firefox without flashing cmd.exe.
        if let Ok(mut child) = Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        {
            let _ = child.try_wait();
            return Ok(());
        }

        // 2. Fallback to `open::that_detached` (cmd /C start).
        if open::that_detached(url).is_ok() {
            return Ok(());
        }

        // 3. Final Windows fallback via Explorer's shell handler.
        if Command::new("explorer.exe").arg(url).spawn().is_ok() {
            return Ok(());
        }

        Err(format!("Failed to launch default browser for {url}"))
    }

    #[cfg(not(target_os = "windows"))]
    {
        open::that_detached(url).map_err(|err| format!("{err}"))
    }
}

async fn is_syncview_running_on(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let probe = async {
        let mut stream = tokio::net::TcpStream::connect(addr).await.ok()?;
        let req = format!(
            "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
        );
        stream.write_all(req.as_bytes()).await.ok()?;
        let mut buf = [0u8; 512];
        let n = stream.read(&mut buf).await.ok()?;
        let text = std::str::from_utf8(&buf[..n]).ok()?;
        Some(text.contains("200 OK") && text.contains("steamTf2Detected"))
    };
    tokio::time::timeout(Duration::from_millis(400), probe)
        .await
        .ok()
        .flatten()
        .unwrap_or(false)
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let args: Vec<String> = std::env::args().collect();
    let no_open = args.iter().any(|a| a == "--no-open");
    let explicit_port = args
        .windows(2)
        .find(|w| w[0] == "--port")
        .and_then(|w| w[1].parse::<u16>().ok())
        .or_else(|| std::env::var("JUMPLAB_PORT").ok().and_then(|v| v.parse().ok()))
        .or_else(|| std::env::var("SYNCVIEW_PORT").ok().and_then(|v| v.parse().ok()));
    let requested_port = explicit_port.unwrap_or(47200);

    let (listener, port) = match tokio::net::TcpListener::bind(SocketAddr::from((
        [127, 0, 0, 1],
        requested_port,
    )))
    .await
    {
        Ok(listener) => (listener, requested_port),
        Err(err) if err.kind() == ErrorKind::AddrInUse => {
            if is_syncview_running_on(requested_port).await {
                let existing_url = format!("http://localhost:{requested_port}");
                #[cfg(any(not(debug_assertions), feature = "embed-web"))]
                if !no_open {
                    info!(
                        "JumpLab is already running at {existing_url} — opening browser."
                    );
                    let open_target = existing_url.clone();
                    if let Ok(Err(e)) =
                        tokio::task::spawn_blocking(move || open_in_browser(&open_target)).await
                    {
                        warn!("Could not auto-open browser ({e}). Open {existing_url} manually.");
                    }
                    return Ok(());
                }
                anyhow::bail!(
                    "Port {requested_port} is already in use by another JumpLab instance ({existing_url}). Close the existing server or pass --port <PORT>."
                );
            }

            if explicit_port.is_some() {
                return Err(err.into());
            }

            let mut bound = None;
            for candidate in (requested_port.saturating_add(1))..=(requested_port.saturating_add(20))
            {
                if let Ok(l) =
                    tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], candidate)))
                        .await
                {
                    warn!(
                        "Port {requested_port} is busy; starting JumpLab on http://localhost:{candidate} instead."
                    );
                    bound = Some((l, candidate));
                    break;
                }
            }
            bound.ok_or(err)?
        }
        Err(err) => return Err(err.into()),
    };

    let app_state = AppState::new(port);
    let tf2_status = {
        let cfg = app_state.config.read().await;
        if cfg.steam_tf2_path.is_some() {
            "Detected (using local TF2 textures, models & audio)"
        } else {
            "Not detected (using FastDL maps & synth audio — set tf/ path in Settings if installed)"
        }
    };

    let update_state = app_state.clone();
    let app = Router::new()
        .merge(routes::api_router(app_state))
        .fallback(embedded::fallback_handler)
        .layer(localhost_cors_layer())
        .layer(TraceLayer::new_for_http());

    let url = format!("http://localhost:{port}");
    println!();
    println!("============================================================");
    println!("  JumpLab v{} — TF2 Jump 3D Replay & Drone Studio", env!("CARGO_PKG_VERSION"));
    println!("  Made by Jadro  |  https://github.com/Jadro20/jumplab");
    println!("============================================================");
    println!();
    println!("  App URL:  {url}");
    println!("  TF2 VPKs: {tf2_status}");
    #[cfg(any(not(debug_assertions), feature = "embed-web"))]
    if !no_open {
        println!("  Browser:  Opening automatically...");
    }
    println!();
    println!("  TIP: Keep this window open while using JumpLab.");
    println!("       Close this window (or press Ctrl+C) when you're done.");
    println!("============================================================");
    println!();
    info!("JumpLab Local Server listening on {url} (Press Ctrl+C to stop)");

    // Warm the GitHub release update check in the background (non-blocking, 6h disk cache).
    tokio::spawn(async move {
        let (cache_dir, enabled) = {
            let cfg = update_state.config.read().await;
            (cfg.cache_dir.clone(), cfg.check_updates)
        };
        if !enabled {
            return;
        }
        let info = update::check_for_updates(&cache_dir, false).await;
        if info.update_available {
            println!(
                "  Update:   JumpLab v{} is available! ({})",
                info.latest_version.as_deref().unwrap_or(""),
                info.release_url
            );
        }
        *update_state.update_info.write().await = Some(info);
    });

    // In release / embedded single-binary mode, wait until the local server is accepting
    // requests and then open the user's default browser reliably (including Microsoft Edge).
    #[cfg(any(not(debug_assertions), feature = "embed-web"))]
    if !no_open {
        let open_url = url.clone();
        tokio::spawn(async move {
            for _ in 0..40 {
                if is_syncview_running_on(port).await {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            let target = open_url.clone();
            match tokio::task::spawn_blocking(move || open_in_browser(&target)).await {
                Ok(Ok(())) => {}
                Ok(Err(e)) => {
                    warn!("Could not auto-open browser ({e}). Open {open_url} manually.");
                }
                Err(e) => {
                    warn!("Browser launcher task failed ({e}). Open {open_url} manually.");
                }
            }
        });
    }
    #[cfg(not(any(not(debug_assertions), feature = "embed-web")))]
    let _ = no_open;

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::is_allowed_localhost_origin;

    #[test]
    fn allows_valid_localhost_and_loopback_origins() {
        assert!(is_allowed_localhost_origin("http://localhost"));
        assert!(is_allowed_localhost_origin("http://localhost:47200"));
        assert!(is_allowed_localhost_origin("http://localhost:5173"));
        assert!(is_allowed_localhost_origin("https://localhost:8443"));
        assert!(is_allowed_localhost_origin("HTTP://LOCALHOST:3000"));
        assert!(is_allowed_localhost_origin("http://127.0.0.1"));
        assert!(is_allowed_localhost_origin("http://127.0.0.1:47200"));
        assert!(is_allowed_localhost_origin("https://127.0.0.1:5173"));
    }

    #[test]
    fn rejects_non_localhost_or_malformed_origins() {
        assert!(!is_allowed_localhost_origin("https://example.com"));
        assert!(!is_allowed_localhost_origin("http://localhost.evil.com"));
        assert!(!is_allowed_localhost_origin("http://127.0.0.1.evil.com:47200"));
        assert!(!is_allowed_localhost_origin("http://evil.com/localhost"));
        assert!(!is_allowed_localhost_origin("http://user@localhost:47200"));
        assert!(!is_allowed_localhost_origin("http://localhost:47200/extra"));
        assert!(!is_allowed_localhost_origin("http://localhost:"));
        assert!(!is_allowed_localhost_origin("http://localhost:+80"));
        assert!(!is_allowed_localhost_origin("http://localhost:0"));
        assert!(!is_allowed_localhost_origin("http://localhost:70000"));
        assert!(!is_allowed_localhost_origin("ftp://localhost:47200"));
        assert!(!is_allowed_localhost_origin("file://localhost"));
        assert!(!is_allowed_localhost_origin("null"));
        assert!(!is_allowed_localhost_origin(""));
    }
}
