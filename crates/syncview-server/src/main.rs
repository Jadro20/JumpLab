mod embedded;
mod items_game;
mod routes;
mod state;

use axum::Router;
use state::AppState;
use std::io::ErrorKind;
use std::net::SocketAddr;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;
use tracing::{info, warn};
use tracing_subscriber::EnvFilter;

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
                        "TF2 Jump SyncView is already running at {existing_url} — opening browser."
                    );
                    let _ = open::that(&existing_url);
                    return Ok(());
                }
                anyhow::bail!(
                    "Port {requested_port} is already in use by another SyncView instance ({existing_url}). Close the existing server or pass --port <PORT>."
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
                        "Port {requested_port} is busy; starting TF2 Jump SyncView on http://localhost:{candidate} instead."
                    );
                    bound = Some((l, candidate));
                    break;
                }
            }
            bound.ok_or(err)?
        }
        Err(err) => return Err(err.into()),
    };

    let app_state = AppState::new();

    let app = Router::new()
        .merge(routes::api_router(app_state))
        .fallback(embedded::fallback_handler)
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http());

    let url = format!("http://localhost:{port}");
    info!("TF2 Jump SyncView Local Server listening on {url}");

    // In release / embedded single-binary mode, automatically open the user's browser!
    #[cfg(any(not(debug_assertions), feature = "embed-web"))]
    if !no_open {
        let open_url = url.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(300)).await;
            let _ = open::that(open_url);
        });
    }
    #[cfg(not(any(not(debug_assertions), feature = "embed-web")))]
    let _ = no_open;

    axum::serve(listener, app).await?;
    Ok(())
}
