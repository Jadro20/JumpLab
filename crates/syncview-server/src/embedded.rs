use axum::body::Body;
use axum::http::{header, StatusCode, Uri};
use axum::response::{IntoResponse, Response};

#[cfg(any(not(debug_assertions), feature = "embed-web"))]
mod prod {
    use super::*;
    use rust_embed::RustEmbed;

    #[derive(RustEmbed)]
    #[folder = "../../web/dist/"]
    struct WebAssets;

    pub fn serve_static(uri: Uri) -> Response {
        let path = uri.path().trim_start_matches('/');
        let candidate = if path.is_empty() { "index.html" } else { path };

        if let Some(asset) = WebAssets::get(candidate) {
            return response_from_bytes(candidate, asset.data.into_owned());
        }
        // SPA fallback to index.html
        if let Some(index) = WebAssets::get("index.html") {
            return response_from_bytes("index.html", index.data.into_owned());
        }
        (StatusCode::NOT_FOUND, "Embedded frontend assets not found").into_response()
    }
}

#[cfg(not(any(not(debug_assertions), feature = "embed-web")))]
mod dev {
    use super::*;
    use rust_embed as _;
    use std::path::PathBuf;

    pub fn serve_static(uri: Uri) -> Response {
        // In debug mode, try serving from `web/dist` if built; otherwise show dev hint.
        let dist_dir = PathBuf::from("web/dist");
        if dist_dir.is_dir() {
            let path = uri.path().trim_start_matches('/');
            let candidate = if path.is_empty() { "index.html" } else { path };
            let file_path = dist_dir.join(candidate);
            if file_path.is_file() {
                if let Ok(bytes) = std::fs::read(&file_path) {
                    return response_from_bytes(candidate, bytes);
                }
            }
            let index_path = dist_dir.join("index.html");
            if index_path.is_file() {
                if let Ok(bytes) = std::fs::read(&index_path) {
                    return response_from_bytes("index.html", bytes);
                }
            }
        }
        (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
            r#"<!doctype html><html><body style="background:#09090b;color:#f4f4f5;font-family:sans-serif;padding:2rem">
            <h2>TF2 Jump SyncView Local Server (Dev Mode)</h2>
            <p>API server is running on <code>http://localhost:47200</code>.</p>
            <p>Start the Vite frontend with <code>npm --prefix web run dev</code> and open <a style="color:#f59e0b" href="http://localhost:5173">http://localhost:5173</a>, or build the bundle with <code>npm --prefix web run build</code>.</p>
            </body></html>"#,
        )
            .into_response()
    }
}

fn response_from_bytes(path: &str, bytes: Vec<u8>) -> Response {
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime.as_ref())
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

pub async fn fallback_handler(uri: Uri) -> Response {
    #[cfg(any(not(debug_assertions), feature = "embed-web"))]
    {
        prod::serve_static(uri)
    }
    #[cfg(not(any(not(debug_assertions), feature = "embed-web")))]
    {
        dev::serve_static(uri)
    }
}
