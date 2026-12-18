use crate::state::AppState;
use crate::update::{check_for_updates, UpdateInfo};
use async_stream::stream;
use axum::extract::{DefaultBodyLimit, Multipart, Path, Query, State};
use axum::http::{header, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use futures_util::Stream;
use serde::{Deserialize, Serialize};
use std::convert::Infallible;
use std::fs;
use std::path::{Component, Path as FsPath, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use syncview_bsp::{
    compile_bsp_to_bundle, compile_standalone_mdl_to_bundle, MapBundleManifest,
    StandaloneModelManifest, VpkCollection, MAP_BUNDLE_VERSION,
};
use syncview_demo::{
    encode_syncrun, inspect_demo, read_syncrun_metadata, slice_demo, DemoInspection, RunMetadata,
    SliceRequest,
};
use syncview_tempus::{
    decompress_bsp_bytes_if_needed, find_local_bsp, find_loose_asset_roots, find_sound_vpks,
    find_vpk_dirs, is_valid_tf2_install, sanitize_map_name, tempus_class_name, AppConfig,
    AppConfigPatch, CacheStats,
};
use tokio::sync::mpsc;
use tracing::{error, info};

pub fn api_router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/update", get(get_update_info))
        .route("/api/config", get(get_config).patch(patch_config))
        .route("/api/cache", delete(clear_cache))
        .route("/api/runs", get(list_cached_runs))
        .route("/api/runs/tempus/{record_id}", post(prepare_tempus_run))
        .route("/api/runs/local/inspect", post(inspect_local_demo))
        .route("/api/runs/local", post(slice_local_demo))
        .route("/api/runs/{run_id}/track", get(get_run_track))
        .route("/api/maps/upload", post(upload_local_bsp))
        .route("/api/maps/{map_name}/prepare", post(prepare_map))
        .route("/api/maps/{map_name}/doors", get(get_map_doors))
        .route("/api/maps/{map_name}/drone-brushes", get(get_drone_brushes))
        .route("/api/maps/{map_name}/bundle", get(get_map_bundle))
        .route("/api/maps/{map_name}/geometry.bin", get(get_map_geometry))
        .route("/api/maps/{map_name}/triggers.bin", get(get_map_triggers))
        .route("/api/maps/{map_name}/lightmap.png", get(get_map_lightmap))
        .route("/api/maps/{map_name}/skybox/{file}", get(get_map_skybox))
        .route("/api/maps/{map_name}/textures/{file}", get(get_map_texture))
        .route("/api/tf2/assets/status", get(get_tf2_assets_status))
        .route("/api/tf2/models/{key}/manifest", get(get_tf2_model_manifest))
        .route("/api/tf2/models/{key}/geometry.bin", get(get_tf2_model_geometry))
        .route("/api/tf2/models/{key}/animations.bin", get(get_tf2_model_animations))
        .route("/api/tf2/models/{key}/textures/{file}", get(get_tf2_model_texture))
        .route("/api/tf2/weapon-finish/{key}", get(get_weapon_finish))
        .route("/api/tf2/cosmetic/manifest", get(get_tf2_cosmetic_manifest))
        .route("/api/tf2/sounds/{key}", get(get_tf2_sound))
        .route("/api/tempus/{*sub_path}", get(proxy_tempus))
        .layer(DefaultBodyLimit::max(1024 * 1024 * 1024))
        .with_state(state)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HealthResponse {
    status: &'static str,
    version: &'static str,
    port: u16,
    steam_tf2_detected: bool,
}

async fn health(State(state): State<AppState>) -> Json<HealthResponse> {
    let cfg = state.config.read().await;
    Json(HealthResponse {
        status: "ok",
        version: env!("CARGO_PKG_VERSION"),
        port: state.port,
        steam_tf2_detected: cfg.steam_tf2_path.is_some(),
    })
}

#[derive(Deserialize)]
struct UpdateQuery {
    force: Option<u8>,
}

async fn get_update_info(
    State(state): State<AppState>,
    Query(q): Query<UpdateQuery>,
) -> Json<UpdateInfo> {
    let force = q.force.unwrap_or(0) != 0;
    let (cache_dir, enabled) = {
        let cfg = state.config.read().await;
        (cfg.cache_dir.clone(), cfg.check_updates)
    };
    if !force && !enabled {
        return Json(UpdateInfo {
            current_version: crate::update::CURRENT_VERSION.to_string(),
            latest_version: None,
            update_available: false,
            release_name: None,
            release_url: "https://github.com/Jadro20/JumpLab/releases/latest".to_string(),
            download_url: None,
            asset_name: None,
            asset_size_bytes: None,
            published_at: None,
            highlights: Vec::new(),
            checked_at: None,
            status: "disabled".to_string(),
        });
    }
    if !force {
        if let Some(cached) = state.update_info.read().await.clone() {
            return Json(cached);
        }
    }
    let info = check_for_updates(&cache_dir, force).await;
    *state.update_info.write().await = Some(info.clone());
    Json(info)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ConfigResponse {
    config: AppConfig,
    cache_stats: CacheStats,
}

async fn get_config(State(state): State<AppState>) -> Json<ConfigResponse> {
    let cfg = state.config.read().await.clone();
    let cache_stats = cfg.cache_stats();
    Json(ConfigResponse {
        config: cfg,
        cache_stats,
    })
}

async fn patch_config(
    State(state): State<AppState>,
    Json(patch): Json<AppConfigPatch>,
) -> Result<Json<ConfigResponse>, ApiError> {
    let mut cfg = state.config.write().await;
    cfg.apply_patch(patch);
    cfg.ensure_dirs()?;
    cfg.save()?;
    *state.sound_vpks.write().await = None;
    let cache_stats = cfg.cache_stats();
    Ok(Json(ConfigResponse {
        config: cfg.clone(),
        cache_stats,
    }))
}

#[derive(Deserialize)]
struct ClearCacheQuery {
    scope: Option<String>,
}

async fn clear_cache(
    State(state): State<AppState>,
    Query(q): Query<ClearCacheQuery>,
) -> Result<Json<CacheStats>, ApiError> {
    let cfg = state.config.read().await.clone();
    let scope = q.scope.as_deref().unwrap_or("all");
    let dirs_to_clear: Vec<PathBuf> = match scope {
        "runs" => vec![cfg.runs_dir()],
        "demos" => vec![cfg.demos_dir()],
        "maps" => vec![cfg.maps_dir(), cfg.bsp_dir()],
        _ => vec![
            cfg.runs_dir(),
            cfg.demos_dir(),
            cfg.maps_dir(),
            cfg.bsp_dir(),
            cfg.models_dir(),
        ],
    };
    for d in dirs_to_clear {
        if d.exists() {
            let _ = fs::remove_dir_all(&d);
        }
    }
    cfg.ensure_dirs()?;
    Ok(Json(cfg.cache_stats()))
}

async fn list_cached_runs(State(state): State<AppState>) -> Json<Vec<RunMetadata>> {
    let cfg = state.config.read().await.clone();
    let mut runs = Vec::new();
    if let Ok(entries) = fs::read_dir(cfg.runs_dir()) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) == Some("syncrun") {
                if let Ok(bytes) = fs::read(&path) {
                    if let Ok(meta) = read_syncrun_metadata(&bytes) {
                        runs.push(meta);
                    }
                }
            }
        }
    }
    runs.sort_by(|a, b| b.run_id.cmp(&a.run_id));
    Json(runs)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SseProgress {
    stage: String,
    message: String,
    downloaded_bytes: Option<u64>,
    total_bytes: Option<u64>,
    percent: Option<f32>,
}

fn sse_json<T: Serialize>(event_name: &str, payload: &T) -> Event {
    let data = serde_json::to_string(payload).unwrap_or_else(|_| "{}".to_string());
    Event::default().event(event_name).data(data)
}

async fn prepare_tempus_run(
    State(state): State<AppState>,
    Path(record_id): Path<u64>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let (tx, mut rx) = mpsc::channel::<Event>(32);

    tokio::spawn(async move {
        let send_progress = |stage: &str, msg: String, dl: Option<u64>, tot: Option<u64>, pct: Option<f32>| {
            sse_json(
                "progress",
                &SseProgress {
                    stage: stage.to_string(),
                    message: msg,
                    downloaded_bytes: dl,
                    total_bytes: tot,
                    percent: pct,
                },
            )
        };

        let cfg = state.config.read().await.clone();
        let _ = cfg.ensure_dirs();
        let run_id = format!("tempus-{record_id}");
        let syncrun_path = cfg.runs_dir().join(format!("{run_id}.syncrun"));

        // 1. Check .syncrun disk cache (re-slice if cosmetics weren't extracted yet)
        if syncrun_path.is_file() {
            if let Ok(bytes) = fs::read(&syncrun_path) {
                if let Ok(meta) = read_syncrun_metadata(&bytes) {
                    let has_unresolved = meta
                        .cosmetics
                        .iter()
                        .any(|c| c.model_path.is_empty() && c.item_def_index > 0);
                    let expected_pre_start =
                        (meta.run_start_tick - syncview_demo::DEFAULT_PRE_PADDING_TICKS).max(0);
                    let has_prespeed_preroll = meta.start_tick <= expected_pre_start + 35;
                    let can_reslice_unusuals = !meta.unusuals_extracted
                        && meta.demo_id.map_or(false, |did| {
                            cfg.demos_dir().join(format!("tempus-demo-{did}.dem")).is_file()
                        });
                    if meta.cosmetics_extracted
                        && meta.shots_extracted
                        && !has_unresolved
                        && has_prespeed_preroll
                        && !can_reslice_unusuals
                    {
                        let _ = tx
                            .send(send_progress(
                                "cached",
                                format!("Loaded cached run #{record_id}"),
                                None,
                                None,
                                Some(100.0),
                            ))
                            .await;
                        let _ = tx.send(sse_json("done", &meta)).await;
                        return;
                    }
                }
            }
        }

        // 2. Fetch Tempus record overview
        let _ = tx
            .send(send_progress(
                "resolving",
                format!("Fetching Tempus record #{record_id} metadata..."),
                None,
                None,
                Some(5.0),
            ))
            .await;

        let overview = match state.tempus.get_record_overview(record_id).await {
            Ok(o) => o,
            Err(e) => {
                let _ = tx
                    .send(sse_json("error", &serde_json::json!({ "message": e.to_string() })))
                    .await;
                return;
            }
        };

        let demo_id = overview
            .demo_info
            .as_ref()
            .map(|d| d.id)
            .or(overview.record_info.demo_id);
        let Some(demo_id) = demo_id else {
            let _ = tx
                .send(sse_json(
                    "error",
                    &serde_json::json!({ "message": format!("Record #{record_id} has no associated STV demo on Tempus") }),
                ))
                .await;
            return;
        };

        // Resolve demo download URL
        let mut demo_url = overview.demo_info.as_ref().and_then(|d| d.url.clone());
        let mut demo_map = overview
            .map_info
            .as_ref()
            .map(|m| m.name.clone())
            .or_else(|| overview.demo_info.as_ref().and_then(|d| d.mapname.clone()));

        if demo_url.is_none() {
            match state.tempus.get_demo_overview(demo_id).await {
                Ok(d_ov) => {
                    demo_url = d_ov.demo_info.url;
                    if demo_map.is_none() {
                        demo_map = d_ov.demo_info.mapname;
                    }
                }
                Err(e) => {
                    let _ = tx
                        .send(sse_json("error", &serde_json::json!({ "message": e.to_string() })))
                        .await;
                    return;
                }
            }
        }

        let Some(url) = demo_url else {
            let _ = tx
                .send(sse_json(
                    "error",
                    &serde_json::json!({ "message": format!("Demo #{demo_id} has no downloadable URL yet") }),
                ))
                .await;
            return;
        };

        // 3. Stream-download & extract .dem.zip
        let dem_path = cfg.demos_dir().join(format!("tempus-demo-{demo_id}.dem"));
        let tx_dl = tx.clone();
        let dl_res = state
            .tempus
            .download_and_extract_demo(&url, &dem_path, |prog| {
                let pct = prog.total_bytes.map(|t| {
                    if t > 0 {
                        10.0 + (prog.downloaded_bytes as f32 / t as f32) * 65.0
                    } else {
                        20.0
                    }
                });
                let msg = if prog.stage == "extracting_demo" {
                    format!("Unzipping STV demo #{demo_id}...")
                } else if let Some(tot) = prog.total_bytes {
                    format!(
                        "Downloading STV demo #{demo_id}: {:.1} / {:.1} MB",
                        prog.downloaded_bytes as f64 / 1_048_576.0,
                        tot as f64 / 1_048_576.0
                    )
                } else {
                    format!(
                        "Downloading STV demo #{demo_id}: {:.1} MB",
                        prog.downloaded_bytes as f64 / 1_048_576.0
                    )
                };
                let _ = tx_dl.try_send(sse_json(
                    "progress",
                    &SseProgress {
                        stage: prog.stage,
                        message: msg,
                        downloaded_bytes: Some(prog.downloaded_bytes),
                        total_bytes: prog.total_bytes,
                        percent: pct,
                    },
                ));
            })
            .await;

        if let Err(e) = dl_res {
            let _ = tx
                .send(sse_json("error", &serde_json::json!({ "message": e.to_string() })))
                .await;
            return;
        }

        // 4. Slice the run out of the STV demo in a blocking worker thread
        let _ = tx
            .send(send_progress(
                "slicing",
                format!("Parsing & slicing record #{record_id} from demo #{demo_id}..."),
                None,
                None,
                Some(82.0),
            ))
            .await;

        let slice_req = SliceRequest {
            run_id: run_id.clone(),
            source: "tempus".to_string(),
            record_id: Some(record_id),
            demo_id: Some(demo_id),
            target_steam_id: overview.player_info.as_ref().and_then(|p| p.steamid.clone()),
            target_player_name: overview.player_info.as_ref().map(|p| p.name.clone()),
            target_entity_id: None,
            run_start_tick: overview.record_info.demo_start_tick.map(|t| t as i32),
            run_end_tick: overview.record_info.demo_end_tick.map(|t| t as i32),
            pre_padding_ticks: syncview_demo::DEFAULT_PRE_PADDING_TICKS,
            post_padding_ticks: syncview_demo::DEFAULT_POST_PADDING_TICKS,
            zone_type: overview.zone_info.as_ref().and_then(|z| z.zone_type.clone()),
            zone_index: overview.zone_info.as_ref().and_then(|z| z.zoneindex),
            duration_seconds: Some(overview.record_info.duration),
            player_class_hint: Some(tempus_class_name(overview.record_info.class).to_string()),
        };

        let syncrun_path_clone = syncrun_path.clone();
        let slice_res = tokio::task::spawn_blocking(move || -> anyhow::Result<RunMetadata> {
            let dem_bytes = fs::read(&dem_path)?;
            let mut run = slice_demo(&dem_bytes, slice_req)?;
            if run.metadata.map_name.is_empty() {
                if let Some(m) = demo_map {
                    run.metadata.map_name = m;
                }
            }
            let encoded = encode_syncrun(&run)?;
            fs::write(&syncrun_path_clone, encoded)?;
            Ok(run.metadata)
        })
        .await;

        match slice_res {
            Ok(Ok(meta)) => {
                let _ = tx
                    .send(send_progress(
                        "ready",
                        format!("Sliced {} ({} ticks)", meta.player_name, meta.tick_count),
                        None,
                        None,
                        Some(100.0),
                    ))
                    .await;
                let _ = tx.send(sse_json("done", &meta)).await;
            }
            Ok(Err(e)) => {
                error!("Slice failed for record {}: {e}", record_id);
                let _ = tx
                    .send(sse_json("error", &serde_json::json!({ "message": e.to_string() })))
                    .await;
            }
            Err(e) => {
                let _ = tx
                    .send(sse_json("error", &serde_json::json!({ "message": format!("worker error: {e}") })))
                    .await;
            }
        }
    });

    let sse_stream = stream! {
        while let Some(ev) = rx.recv().await {
            yield Ok(ev);
        }
    };
    Sse::new(sse_stream).keep_alive(KeepAlive::default())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalInspectResponse {
    demo_key: String,
    file_name: String,
    inspection: DemoInspection,
}

async fn inspect_local_demo(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Result<Json<LocalInspectResponse>, ApiError> {
    let cfg = state.config.read().await.clone();
    cfg.ensure_dirs()?;

    while let Some(field) = multipart.next_field().await.map_err(anyhow::Error::from)? {
        let fname = field.file_name().unwrap_or("upload.dem").to_string();
        let data = field.bytes().await.map_err(anyhow::Error::from)?;
        if data.is_empty() {
            continue;
        }
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let demo_key = format!("local-{ts}");
        let dem_path = cfg.demos_dir().join(format!("{demo_key}.dem"));
        fs::write(&dem_path, &data)?;

        let bytes_vec = data.to_vec();
        let inspection = tokio::task::spawn_blocking(move || inspect_demo(&bytes_vec))
            .await
            .map_err(anyhow::Error::from)??;

        return Ok(Json(LocalInspectResponse {
            demo_key,
            file_name: fname,
            inspection,
        }));
    }

    Err(ApiError(anyhow::anyhow!("No .dem file field provided in upload")))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SliceLocalRequest {
    demo_key: String,
    player_entity_id: Option<u32>,
    player_name: Option<String>,
    steam_id: Option<String>,
    start_tick: Option<i32>,
    end_tick: Option<i32>,
}

async fn slice_local_demo(
    State(state): State<AppState>,
    Json(body): Json<SliceLocalRequest>,
) -> Result<Json<RunMetadata>, ApiError> {
    let cfg = state.config.read().await.clone();
    cfg.ensure_dirs()?;

    let safe_key = validate_safe_id(&body.demo_key, "demo key")?;
    let dem_file = format!("{safe_key}.dem");
    let dem_path = resolve_existing_contained_file(
        &cfg.demos_dir(),
        &[&dem_file],
        &format!("Uploaded demo '{safe_key}' not found"),
    )?;

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let run_id = format!("local-{ts}");
    let out_path = cfg.runs_dir().join(format!("{run_id}.syncrun"));

    let req = SliceRequest {
        run_id: run_id.clone(),
        source: "local".to_string(),
        target_entity_id: body.player_entity_id,
        target_player_name: body.player_name,
        target_steam_id: body.steam_id,
        run_start_tick: body.start_tick,
        run_end_tick: body.end_tick,
        pre_padding_ticks: 0,
        post_padding_ticks: 0,
        ..Default::default()
    };

    let meta = tokio::task::spawn_blocking(move || -> anyhow::Result<RunMetadata> {
        let bytes = fs::read(&dem_path)?;
        let run = slice_demo(&bytes, req)?;
        let encoded = encode_syncrun(&run)?;
        fs::write(&out_path, encoded)?;
        Ok(run.metadata)
    })
    .await
    .map_err(anyhow::Error::from)??;

    Ok(Json(meta))
}

async fn get_run_track(
    State(state): State<AppState>,
    Path(run_id): Path<String>,
) -> Result<Response, ApiError> {
    let cfg = state.config.read().await.clone();
    let safe = validate_safe_id(&run_id, "run ID")?;
    let file_name = format!("{safe}.syncrun");
    let bytes = read_contained_file(
        &cfg.runs_dir(),
        &[&file_name],
        &format!("Run '{safe}' not found"),
    )?;
    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/octet-stream")],
        bytes,
    )
        .into_response())
}

async fn prepare_map(
    State(state): State<AppState>,
    Path(map_name): Path<String>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, ApiError> {
    let clean = validate_map_name(&map_name)?;
    let (tx, mut rx) = mpsc::channel::<Event>(32);

    tokio::spawn(async move {
        let cfg = state.config.read().await.clone();
        let _ = cfg.ensure_dirs();
        let Ok(map_out_dir) = verify_contained_dir(&cfg.maps_dir(), &[&clean]) else {
            let _ = tx
                .send(sse_json("error", &serde_json::json!({ "message": "Invalid map output directory" })))
                .await;
            return;
        };
        let manifest_path = map_out_dir.join("manifest.json");

        // 1. Check compiled map bundle cache
        if manifest_path.is_file() {
            if let Ok(raw) = fs::read_to_string(&manifest_path) {
                if let Ok(manifest) = serde_json::from_str::<MapBundleManifest>(&raw) {
                    if manifest.version == MAP_BUNDLE_VERSION
                        && map_out_dir.join("geometry.bin").is_file()
                    {
                        let _ = tx
                            .send(sse_json(
                                "progress",
                                &SseProgress {
                                    stage: "cached".into(),
                                    message: format!("Loaded cached map {clean}"),
                                    downloaded_bytes: None,
                                    total_bytes: None,
                                    percent: Some(100.0),
                                },
                            ))
                            .await;
                        let _ = tx.send(sse_json("done", &manifest)).await;
                        return;
                    }
                }
            }
        }

        // 2. Locate BSP locally (Steam TF2 -> local cache) or download via FastDL
        let (bsp_path, bsp_source) = match find_local_bsp(
            &clean,
            cfg.steam_tf2_path.as_deref(),
            &cfg.bsp_dir(),
        ) {
            Some((p, src)) => {
                let _ = tx
                    .send(sse_json(
                        "progress",
                        &SseProgress {
                            stage: "located_bsp".into(),
                            message: format!("Found {clean}.bsp ({src})"),
                            downloaded_bytes: None,
                            total_bytes: None,
                            percent: Some(30.0),
                        },
                    ))
                    .await;
                (p, src.to_string())
            }
            None => {
                let dest = cfg.bsp_dir().join(format!("{clean}.bsp"));
                let tx_dl = tx.clone();
                let clean_c = clean.clone();
                let dl_res = state
                    .tempus
                    .download_bsp_from_fastdl(&clean, &cfg.fastdl_mirrors, &dest, |prog| {
                        let pct = prog.total_bytes.map(|t| {
                            if t > 0 {
                                10.0 + (prog.downloaded_bytes as f32 / t as f32) * 55.0
                            } else {
                                25.0
                            }
                        });
                        let msg = if prog.stage == "decompressing_bsp" {
                            format!("Decompressing {clean_c}.bsp.bz2...")
                        } else if let Some(tot) = prog.total_bytes {
                            format!(
                                "Downloading {clean_c}.bsp: {:.1} / {:.1} MB",
                                prog.downloaded_bytes as f64 / 1_048_576.0,
                                tot as f64 / 1_048_576.0
                            )
                        } else {
                            format!(
                                "Downloading {clean_c}.bsp: {:.1} MB",
                                prog.downloaded_bytes as f64 / 1_048_576.0
                            )
                        };
                        let _ = tx_dl.try_send(sse_json(
                            "progress",
                            &SseProgress {
                                stage: prog.stage,
                                message: msg,
                                downloaded_bytes: Some(prog.downloaded_bytes),
                                total_bytes: prog.total_bytes,
                                percent: pct,
                            },
                        ));
                    })
                    .await;

                if let Err(e) = dl_res {
                    let _ = tx
                        .send(sse_json("error", &serde_json::json!({ "message": e.to_string() })))
                        .await;
                    return;
                }
                (dest, "fastdl".to_string())
            }
        };

        // 3. Compile BSP geometry + lightmap atlas + pakfile/VPK textures
        let _ = tx
            .send(sse_json(
                "progress",
                &SseProgress {
                    stage: "compiling_bsp".into(),
                    message: format!("Compiling {clean} geometry, lightmaps & textures..."),
                    downloaded_bytes: None,
                    total_bytes: None,
                    percent: Some(72.0),
                },
            ))
            .await;

        let vpks = find_vpk_dirs(cfg.steam_tf2_path.as_deref());
        let loose_roots = find_loose_asset_roots(cfg.steam_tf2_path.as_deref());
        let clean_c = clean.clone();
        let compile_res = tokio::task::spawn_blocking(move || {
            compile_bsp_to_bundle(&clean_c, &bsp_path, &bsp_source, &vpks, &loose_roots, &map_out_dir)
        })
        .await;

        match compile_res {
            Ok(Ok(manifest)) => {
                let _ = tx
                    .send(sse_json(
                        "progress",
                        &SseProgress {
                            stage: "ready".into(),
                            message: format!(
                                "Map {clean} ready ({} tris)",
                                manifest.index_count / 3
                            ),
                            downloaded_bytes: None,
                            total_bytes: None,
                            percent: Some(100.0),
                        },
                    ))
                    .await;
                let _ = tx.send(sse_json("done", &manifest)).await;
            }
            Ok(Err(e)) => {
                error!("BSP compile failed for {}: {e:#}", clean);
                let _ = tx
                    .send(sse_json("error", &serde_json::json!({ "message": format!("{e:#}") })))
                    .await;
            }
            Err(e) => {
                let _ = tx
                    .send(sse_json("error", &serde_json::json!({ "message": format!("worker error: {e}") })))
                    .await;
            }
        }
    });

    let sse_stream = stream! {
        while let Some(ev) = rx.recv().await {
            yield Ok(ev);
        }
    };
    Ok(Sse::new(sse_stream).keep_alive(KeepAlive::default()))
}

async fn upload_local_bsp(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Result<Json<MapBundleManifest>, ApiError> {
    let cfg = state.config.read().await.clone();
    cfg.ensure_dirs()?;

    while let Some(field) = multipart.next_field().await.map_err(anyhow::Error::from)? {
        let fname = field.file_name().unwrap_or("custom_map.bsp").to_string();
        let data = field.bytes().await.map_err(anyhow::Error::from)?;
        if data.is_empty() {
            continue;
        }
        let clean = sanitize_map_name(&fname);
        if clean.is_empty() || clean.starts_with('.') || clean.contains("..") {
            return Err(ApiError(anyhow::anyhow!("Invalid uploaded BSP filename '{}'", fname)));
        }
        let bsp_bytes = tokio::task::spawn_blocking(move || decompress_bsp_bytes_if_needed(&data))
            .await
            .map_err(anyhow::Error::from)??;
        let bsp_path = cfg.bsp_dir().join(format!("{clean}.bsp"));
        fs::write(&bsp_path, &bsp_bytes)?;

        let out_dir = verify_contained_dir(&cfg.maps_dir(), &[&clean])?;
        let vpks = find_vpk_dirs(cfg.steam_tf2_path.as_deref());
        let loose_roots = find_loose_asset_roots(cfg.steam_tf2_path.as_deref());
        info!("Compiling uploaded BSP {}", bsp_path.display());

        let manifest = tokio::task::spawn_blocking(move || {
            compile_bsp_to_bundle(&clean, &bsp_path, "upload", &vpks, &loose_roots, &out_dir)
        })
        .await
        .map_err(anyhow::Error::from)??;

        return Ok(Json(manifest));
    }

    Err(ApiError(anyhow::anyhow!("No .bsp file field provided")))
}

async fn get_map_doors(
    state: State<AppState>,
    map: Path<String>,
) -> Result<Json<Vec<syncview_bsp::DroneBrushFaces>>, ApiError> {
    let Json(mut brushes) = get_drone_brushes(state, map).await?;
    brushes.retain(|brush| !brush.non_solid);
    Ok(Json(brushes))
}

async fn get_drone_brushes(
    State(state): State<AppState>,
    Path(map_name): Path<String>,
) -> Result<Json<Vec<syncview_bsp::DroneBrushFaces>>, ApiError> {
    let cfg = state.config.read().await.clone();
    let clean = validate_map_name(&map_name)?;
    let Some((path, _)) = find_local_bsp(&clean, cfg.steam_tf2_path.as_deref(), &cfg.bsp_dir()) else {
        return Ok(Json(Vec::new()));
    };
    let faces = tokio::task::spawn_blocking(move || syncview_bsp::read_drone_brush_faces(&path)).await
        .map_err(|e| anyhow::anyhow!("drone brush mesh task: {e}"))??;
    Ok(Json(faces))
}

async fn get_map_bundle(
    State(state): State<AppState>,
    Path(map_name): Path<String>,
) -> Result<Json<MapBundleManifest>, ApiError> {
    let cfg = state.config.read().await.clone();
    let clean = validate_map_name(&map_name)?;
    let bytes = read_contained_file(
        &cfg.maps_dir(),
        &[&clean, "manifest.json"],
        &format!("Map bundle '{clean}' not compiled yet"),
    )?;
    let manifest: MapBundleManifest = serde_json::from_slice(&bytes)?;
    Ok(Json(manifest))
}

async fn get_map_geometry(
    State(state): State<AppState>,
    Path(map_name): Path<String>,
) -> Result<Response, ApiError> {
    let cfg = state.config.read().await.clone();
    let clean = validate_map_name(&map_name)?;
    let bytes = read_contained_file(
        &cfg.maps_dir(),
        &[&clean, "geometry.bin"],
        &format!("geometry.bin missing for '{clean}'"),
    )?;
    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/octet-stream")],
        bytes,
    )
        .into_response())
}

async fn get_map_triggers(
    State(state): State<AppState>,
    Path(map_name): Path<String>,
) -> Result<Response, ApiError> {
    let cfg = state.config.read().await.clone();
    let clean = validate_map_name(&map_name)?;
    let bytes = read_optional_contained_file(&cfg.maps_dir(), &[&clean, "triggers.bin"])?;
    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/octet-stream")],
        bytes,
    )
        .into_response())
}

async fn get_map_lightmap(
    State(state): State<AppState>,
    Path(map_name): Path<String>,
) -> Result<Response, ApiError> {
    let cfg = state.config.read().await.clone();
    let clean = validate_map_name(&map_name)?;
    let bytes = read_contained_file(
        &cfg.maps_dir(),
        &[&clean, "lightmap.png"],
        &format!("lightmap.png missing for '{clean}'"),
    )?;
    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "image/png")],
        bytes,
    )
        .into_response())
}

// --- Local TF2 Player Models, Weapon Models & Authentic Sounds (served from user's Steam VPKs) ---

fn tf2_model_spec(key: &str) -> Option<(&'static str, i32)> {
    match key {
        "soldier" => Some(("models/player/soldier.mdl", 0)),
        "soldier_blu" => Some(("models/player/soldier.mdl", 1)),
        "demo" => Some(("models/player/demo.mdl", 0)),
        "demo_blu" => Some(("models/player/demo.mdl", 1)),
        // First-person c_model arms (animated by c_soldier_animations / c_demo_animations)
        "pov_soldier_arms" => Some(("models/weapons/c_models/c_soldier_arms.mdl", 0)),
        "pov_demo_arms" => Some(("models/weapons/c_models/c_demo_arms.mdl", 0)),
        // Legacy v_models kept for compatibility
        "pov_rocketlauncher" => Some(("models/weapons/v_models/v_rocketlauncher_soldier.mdl", 0)),
        "pov_stickybomb" => Some(("models/weapons/v_models/v_stickybomb_launcher_demo.mdl", 0)),
        "pov_grenadelauncher" => Some(("models/weapons/v_models/v_grenadelauncher_demo.mdl", 0)),
        // Soldier rocket launchers (shared between POV bonemerge & 3rd-person bonemerge)
        "rocketlauncher" => Some(("models/weapons/c_models/c_rocketlauncher/c_rocketlauncher.mdl", 0)),
        "original" => Some(("models/weapons/c_models/c_bet_rocketlauncher/c_bet_rocketlauncher.mdl", 0)),
        "rocketjumper" => Some(("models/weapons/c_models/c_rocketjumper/c_rocketjumper.mdl", 0)),
        "cowmangler" => Some(("models/weapons/c_models/c_drg_cowmangler/c_drg_cowmangler.mdl", 0)),
        "cowmangler_blu" => Some(("models/weapons/c_models/c_drg_cowmangler/c_drg_cowmangler.mdl", 1)),
        "beggars" => Some(("models/weapons/c_models/c_dumpster_device/c_dumpster_device.mdl", 0)),
        "directhit" => Some(("models/weapons/c_models/c_directhit/c_directhit.mdl", 0)),
        "blackbox" => Some(("models/weapons/c_models/c_blackbox/c_blackbox.mdl", 0)),
        "libertylauncher" => Some(("models/weapons/c_models/c_liberty_launcher/c_liberty_launcher.mdl", 0)),
        "airstrike" => Some(("models/workshop/weapons/c_models/c_atom_launcher/c_atom_launcher.mdl", 0)),
        // Soldier shotguns
        "shotgun" => Some(("models/weapons/c_models/c_shotgun/c_shotgun.mdl", 0)),
        "reserveshooter" => Some(("models/weapons/c_models/c_reserve_shooter/c_reserve_shooter.mdl", 0)),
        "panicattack" => Some(("models/workshop/weapons/c_models/c_trenchgun/c_trenchgun.mdl", 0)),
        // Soldier melee
        "shovel" => Some(("models/weapons/c_models/c_shovel/c_shovel.mdl", 0)),
        "marketgardener" => Some(("models/weapons/c_models/c_market_gardener/c_market_gardener.mdl", 0)),
        // Demoman stickybomb launchers
        "stickybomb" => Some(("models/weapons/c_models/c_stickybomb_launcher/c_stickybomb_launcher.mdl", 0)),
        "stickyjumper" => Some(("models/weapons/c_models/c_sticky_jumper/c_sticky_jumper.mdl", 0)),
        "scottishresistance" => Some(("models/weapons/c_models/c_scottish_resistance/c_scottish_resistance.mdl", 0)),
        "quickiebomb" => Some(("models/workshop/weapons/c_models/c_kingmaker_sticky/c_kingmaker_sticky.mdl", 0)),
        // Demoman grenade launchers
        "grenadelauncher" => Some(("models/weapons/c_models/c_grenadelauncher/c_grenadelauncher.mdl", 0)),
        "ironbomber" => Some(("models/workshop/weapons/c_models/c_quadball/c_quadball.mdl", 0)),
        "loosecannon" => Some(("models/weapons/c_models/c_demo_cannon/c_demo_cannon.mdl", 0)),
        "lochnload" => Some(("models/weapons/c_models/c_lochnload/c_lochnload.mdl", 0)),
        // Demoman melee
        "bottle" => Some(("models/weapons/c_models/c_bottle/c_bottle.mdl", 0)),
        // Projectiles
        "w_rocket" => Some(("models/weapons/w_models/w_rocket.mdl", 0)),
        "w_airstrike_rocket" => Some(("models/weapons/w_models/w_rocket_airstrike/w_rocket_airstrike.mdl", 0)),
        "w_stickybomb" => Some(("models/weapons/w_models/w_stickybomb.mdl", 0)),
        "w_stickybomb_blu" => Some(("models/weapons/w_models/w_stickybomb.mdl", 1)),
        "w_pipe" => Some(("models/weapons/w_models/w_grenade_grenadelauncher.mdl", 0)),
        "w_pipe_blu" => Some(("models/weapons/w_models/w_grenade_grenadelauncher.mdl", 1)),
        "w_cannonball" => Some(("models/weapons/w_models/w_cannonball.mdl", 0)),
        _ => None,
    }
}

fn tf2_sound_vpk_path(key: &str) -> Option<&'static str> {
    match key {
        "rocket" => Some("sound/weapons/rocket_shoot.wav"),
        "original" => Some("sound/weapons/quake_rpg_fire_remastered.wav"),
        "quake_explode" => Some("sound/weapons/quake_explosion_remastered.wav"),
        "rocket_jumper" => Some("sound/weapons/rocket_jumper_shoot.wav"),
        "rocket_jumper_explode" => Some("sound/weapons/rocket_jumper_explode1.wav"),
        "cow_mangler" => Some("sound/weapons/cow_mangler_main_shot.wav"),
        "cow_mangler_explode" => Some("sound/weapons/cow_mangler_explode.wav"),
        "directhit" => Some("sound/weapons/rocket_directhit_shoot.wav"),
        "directhit_explode" => Some("sound/weapons/rocket_directhit_explode1.wav"),
        "blackbox" => Some("sound/weapons/rocket_blackbox_shoot.wav"),
        "blackbox_explode" => Some("sound/weapons/rocket_blackbox_explode1.wav"),
        "liberty_launcher" => Some("sound/weapons/rocket_ll_shoot.wav"),
        "airstrike" => Some("sound/weapons/airstrike_fire_01.wav"),
        "airstrike_explode" => Some("sound/weapons/airstrike_small_explosion_01.wav"),
        "shotgun" => Some("sound/weapons/shotgun_shoot.wav"),
        "reserve_shooter" => Some("sound/weapons/reserve_shooter_01.wav"),
        "pipe" => Some("sound/weapons/grenade_launcher_shoot.wav"),
        "loose_cannon" => Some("sound/weapons/loose_cannon_shoot.wav"),
        "loose_cannon_explode" => Some("sound/weapons/loose_cannon_explode.wav"),
        "loch_n_load" => Some("sound/weapons/loch_n_load_shoot.wav"),
        "sticky" => Some("sound/weapons/stickybomblauncher_shoot.wav"),
        "sticky_jumper" => Some("sound/weapons/sticky_jumper_shoot.wav"),
        "sticky_jumper_explode" => Some("sound/weapons/sticky_jumper_explode1.wav"),
        "sticky_det" => Some("sound/weapons/stickybomblauncher_det.wav"),
        "explode1" => Some("sound/weapons/explode1.wav"),
        "explode2" => Some("sound/weapons/explode2.wav"),
        "explode3" => Some("sound/weapons/explode3.wav"),
        _ => None,
    }
}

async fn get_tf2_assets_status(State(state): State<AppState>) -> Json<serde_json::Value> {
    let cfg = state.config.read().await.clone();
    let available = cfg
        .steam_tf2_path
        .as_deref()
        .is_some_and(is_valid_tf2_install);
    let sounds_available = !find_sound_vpks(cfg.steam_tf2_path.as_deref()).is_empty();
    Json(serde_json::json!({
        "available": available,
        "soundsAvailable": sounds_available,
    }))
}

async fn get_tf2_model_manifest(
    State(state): State<AppState>,
    Path(key): Path<String>,
) -> Result<Json<StandaloneModelManifest>, ApiError> {
    let Some((vpk_model_path, skin)) = tf2_model_spec(&key) else {
        return Err(ApiError(anyhow::anyhow!("Unknown TF2 model key '{key}'")));
    };
    let cfg = state.config.read().await.clone();
    let _ = cfg.ensure_dirs();
    let out_dir = verify_contained_dir(&cfg.models_dir(), &[&key])?;
    let vpks = find_vpk_dirs(cfg.steam_tf2_path.as_deref());
    let loose_roots = find_loose_asset_roots(cfg.steam_tf2_path.as_deref());
    if vpks.is_empty() && loose_roots.is_empty() {
        return Err(ApiError(anyhow::anyhow!("Local Steam TF2 installation not configured")));
    }

    let key_c = key.clone();
    let manifest = tokio::task::spawn_blocking(move || {
        compile_standalone_mdl_to_bundle(&key_c, vpk_model_path, skin, &vpks, &loose_roots, &out_dir)
    })
    .await
    .map_err(anyhow::Error::from)??;

    Ok(Json(manifest))
}

fn is_valid_cached_model_key(key: &str) -> bool {
    if tf2_model_spec(key).is_some() {
        return true;
    }
    key.starts_with("cosmetic-")
        && key.len() <= 40
        && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn hash_cosmetic_key(model_path: &str, skin: i32) -> String {
    // Stable FNV-1a 64-bit hash so cache key is deterministic across runs
    let mut h: u64 = 0xcbf29ce484222325;
    for b in model_path.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h ^= (skin as u64) & 0xff;
    h = h.wrapping_mul(0x100000001b3);
    format!("cosmetic-{h:016x}")
}

#[derive(Deserialize)]
struct CosmeticQuery {
    #[serde(default)]
    path: String,
    #[serde(default)]
    skin: i32,
    #[serde(default, alias = "itemDef")]
    item_def: i32,
    #[serde(default, alias = "class")]
    player_class: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CosmeticManifestResponse {
    #[serde(flatten)]
    manifest: StandaloneModelManifest,
    hide_bodygroups: Vec<String>,
}

async fn get_items_game_db(
    state: &AppState,
    loose_roots: &[std::path::PathBuf],
) -> std::sync::Arc<crate::items_game::ItemsGameDb> {
    if let Some(db) = state.items_game.read().await.clone() {
        return db;
    }
    let roots = loose_roots.to_vec();
    let loaded = tokio::task::spawn_blocking(move || {
        std::sync::Arc::new(crate::items_game::ItemsGameDb::load_from_tf_roots(&roots))
    })
    .await
    .unwrap_or_else(|_| std::sync::Arc::new(crate::items_game::ItemsGameDb::empty()));
    *state.items_game.write().await = Some(loaded.clone());
    loaded
}

async fn get_tf2_cosmetic_manifest(
    State(state): State<AppState>,
    Query(q): Query<CosmeticQuery>,
) -> Result<Json<CosmeticManifestResponse>, ApiError> {
    let cfg = state.config.read().await.clone();
    let _ = cfg.ensure_dirs();
    let vpks = find_vpk_dirs(cfg.steam_tf2_path.as_deref());
    let loose_roots = find_loose_asset_roots(cfg.steam_tf2_path.as_deref());
    if vpks.is_empty() && loose_roots.is_empty() {
        return Err(ApiError(anyhow::anyhow!("Local Steam TF2 installation not configured")));
    }

    let items_db = get_items_game_db(&state, &loose_roots).await;
    let item_meta = if q.item_def > 0 {
        items_db.get(q.item_def)
    } else {
        None
    };
    let hide_bodygroups = item_meta
        .map(|m| m.hide_bodygroups.clone())
        .unwrap_or_default();

    let raw_path = if !q.path.trim().is_empty() {
        q.path.clone()
    } else if let Some(m) = item_meta.and_then(|m| m.resolve_model_path(&q.player_class)) {
        m
    } else {
        return Err(ApiError(anyhow::anyhow!(
            "No model path or items_game match for cosmetic itemDef={}",
            q.item_def
        )));
    };

    let clean_path = raw_path
        .trim()
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_ascii_lowercase();
    if !clean_path.starts_with("models/")
        || !clean_path.ends_with(".mdl")
        || clean_path.contains("..")
        || clean_path.contains('\0')
        || clean_path
            .split('/')
            .any(|seg| seg.is_empty() || seg == "." || seg == "..")
    {
        return Err(ApiError(anyhow::anyhow!("Invalid cosmetic model path '{}'", raw_path)));
    }

    let key = hash_cosmetic_key(&clean_path, q.skin);
    let out_dir = verify_contained_dir(&cfg.models_dir(), &[&key])?;
    let skin = q.skin;
    let manifest = tokio::task::spawn_blocking(move || {
        compile_standalone_mdl_to_bundle(&key, &clean_path, skin, &vpks, &loose_roots, &out_dir)
    })
    .await
    .map_err(anyhow::Error::from)??;

    Ok(Json(CosmeticManifestResponse {
        manifest,
        hide_bodygroups,
    }))
}

async fn get_tf2_model_geometry(
    State(state): State<AppState>,
    Path(key): Path<String>,
) -> Result<Response, ApiError> {
    if !is_valid_cached_model_key(&key) {
        return Err(ApiError(anyhow::anyhow!("Unknown TF2 model key '{key}'")));
    }
    let cfg = state.config.read().await.clone();
    let bytes = read_contained_file(
        &cfg.models_dir(),
        &[&key, "geometry.bin"],
        &format!("TF2 model '{key}' geometry not compiled yet"),
    )?;
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CACHE_CONTROL, "no-cache"),
        ],
        bytes,
    )
        .into_response())
}

async fn get_tf2_model_animations(
    State(state): State<AppState>,
    Path(key): Path<String>,
) -> Result<Response, ApiError> {
    if !is_valid_cached_model_key(&key) {
        return Err(ApiError(anyhow::anyhow!("Unknown TF2 model key '{key}'")));
    }
    let cfg = state.config.read().await.clone();
    let bytes = read_contained_file(
        &cfg.models_dir(),
        &[&key, "animations.bin"],
        &format!("TF2 model '{key}' animations not available"),
    )?;
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CACHE_CONTROL, "no-cache"),
        ],
        bytes,
    )
        .into_response())
}

async fn get_weapon_finish(State(state): State<AppState>, Path(key): Path<String>) -> Result<Response, ApiError> {
    let path = match key.as_str() {
        "jungle" => "patterns/camo/jungle_green",
        "desert" => "patterns/camo/desert",
        "gold-reflection" => "cubemaps/cubemap_gold001",
        "gold-pov-rocket" => "models/weapons/v_rocketlauncher/v_rocketlauncher01_gold",
        "gold-pov-grenade" => "models/weapons/v_grenadelauncher/v_grenadelauncher_gold",
        "gold-pov-sticky" => "models/weapons/v_stickybomb_launcher/v_stickybomb_launcher_gold",
        "gold-rocket" => "models/weapons/c_models/c_rocketlauncher/c_rocketlauncher_gold",
        "gold-grenade" => "models/weapons/c_models/c_grenadelauncher/c_grenadelauncher_gold",
        "gold-sticky" => "models/weapons/c_models/c_stickybomb_launcher/c_stickybomb_launcher_gold",
        _ => return Ok(StatusCode::NOT_FOUND.into_response()),
    };
    let install = state.config.read().await.steam_tf2_path.clone();
    let png = tokio::task::spawn_blocking(move || -> anyhow::Result<Option<Vec<u8>>> {
        let dirs = find_vpk_dirs(install.as_deref());
        let roots = find_loose_asset_roots(install.as_deref());
        let prefix = format!("materials/{}", path.rsplit_once('/').unwrap().0);
        let resolver = syncview_bsp::vmt::AssetResolver::new_without_pack(
            roots, VpkCollection::open_all_with_prefixes(&dirs, &[&prefix]));
        let Some(bytes) = resolver.read_asset(&format!("materials/{path}.vtf")) else { return Ok(None) };
        let (w,h,rgba) = syncview_bsp::vtf_decode::decode_vtf(&bytes, 1024)
            .ok_or_else(|| anyhow::anyhow!("Unsupported TF2 finish texture"))?;
        let mut image = image::RgbaImage::from_raw(w,h,rgba).ok_or_else(|| anyhow::anyhow!("Invalid finish image"))?;
        if key == "gold-reflection" {
            let mut atlas = image::RgbaImage::new(w * 6, h);
            image::imageops::replace(&mut atlas, &image, 0, 0);
            for face in 1..6 {
                let (_,_,pixels) = syncview_bsp::vtf_decode::decode_face(&bytes, 1024, face)
                    .ok_or_else(|| anyhow::anyhow!("Missing cubemap face"))?;
                let tile = image::RgbaImage::from_raw(w,h,pixels).ok_or_else(|| anyhow::anyhow!("Invalid cubemap face"))?;
                image::imageops::replace(&mut atlas, &tile, (face as u32 * w).into(), 0);
            }
            image = atlas;
        }
        let mut png = std::io::Cursor::new(Vec::new());
        image.write_to(&mut png, image::ImageFormat::Png)?;
        Ok(Some(png.into_inner()))
    }).await.map_err(anyhow::Error::from)??;
    Ok(match png {
        Some(bytes) => ([(header::CONTENT_TYPE,"image/png"),(header::CACHE_CONTROL,"private, max-age=3600")], bytes).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    })
}

async fn get_tf2_model_texture(
    State(state): State<AppState>,
    Path((key, file)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    if !is_valid_cached_model_key(&key) {
        return Err(ApiError(anyhow::anyhow!("Unknown TF2 model key '{key}'")));
    }
    let safe_file = validate_safe_filename(&file)?;
    let cfg = state.config.read().await.clone();
    let bytes = read_contained_file(
        &cfg.models_dir(),
        &[&key, "textures", safe_file],
        &format!("TF2 model texture '{safe_file}' missing for '{key}'"),
    )?;
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "no-cache"),
        ],
        bytes,
    )
        .into_response())
}

async fn get_tf2_sound(
    State(state): State<AppState>,
    Path(key): Path<String>,
) -> Result<Response, ApiError> {
    let Some(vpk_path) = tf2_sound_vpk_path(&key) else {
        return Err(ApiError(anyhow::anyhow!("Unknown TF2 sound key '{key}'")));
    };

    let cfg = state.config.read().await.clone();

    // Check loose custom sounds first
    for root in find_loose_asset_roots(cfg.steam_tf2_path.as_deref()) {
        let p = root.join(vpk_path);
        if p.is_file() {
            if let Ok(bytes) = fs::read(&p) {
                return Ok((
                    StatusCode::OK,
                    [
                        (header::CONTENT_TYPE, "audio/wav"),
                        (header::CACHE_CONTROL, "public, max-age=86400"),
                    ],
                    bytes,
                )
                    .into_response());
            }
        }
    }

    // Lazily open & cache TF2 sound VPK index
    let cached_vpks = { state.sound_vpks.read().await.clone() };
    let vpks = match cached_vpks {
        Some(v) => v,
        None => {
            let paths = find_sound_vpks(cfg.steam_tf2_path.as_deref());
            if paths.is_empty() {
                return Err(ApiError(anyhow::anyhow!("Local TF2 sound VPKs not found")));
            }
            let opened = tokio::task::spawn_blocking(move || Arc::new(VpkCollection::open_sounds(&paths)))
                .await
                .map_err(anyhow::Error::from)?;
            *state.sound_vpks.write().await = Some(opened.clone());
            opened
        }
    };

    let bytes = tokio::task::spawn_blocking(move || vpks.read_file(vpk_path))
        .await
        .map_err(anyhow::Error::from)?
        .ok_or_else(|| anyhow::anyhow!("Sound '{vpk_path}' not found in local TF2 VPKs"))?;

    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "audio/wav"),
            (header::CACHE_CONTROL, "public, max-age=86400"),
        ],
        bytes,
    )
        .into_response())
}

async fn get_map_skybox(
    State(state): State<AppState>,
    Path((map_name, file)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let cfg = state.config.read().await.clone();
    let clean = validate_map_name(&map_name)?;
    let safe_file = validate_safe_filename(&file)?;
    let bytes = read_contained_file(
        &cfg.maps_dir(),
        &[&clean, "skybox", safe_file],
        &format!("skybox face '{safe_file}' missing for '{clean}'"),
    )?;
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "no-cache"),
        ],
        bytes,
    )
        .into_response())
}

async fn get_map_texture(
    State(state): State<AppState>,
    Path((map_name, file)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let cfg = state.config.read().await.clone();
    let clean = validate_map_name(&map_name)?;
    let safe_file = validate_safe_filename(&file)?;
    let bytes = read_contained_file(
        &cfg.maps_dir(),
        &[&clean, "textures", safe_file],
        &format!("texture '{safe_file}' missing for '{clean}'"),
    )?;
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "no-cache"),
        ],
        bytes,
    )
        .into_response())
}

async fn proxy_tempus(
    State(state): State<AppState>,
    Path(sub_path): Path<String>,
    Query(params): Query<Vec<(String, String)>>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let val = state.tempus.proxy_get(&sub_path, &params).await?;
    Ok(Json(val))
}

fn validate_safe_filename(file: &str) -> Result<&str, ApiError> {
    if file.is_empty()
        || file.len() > 255
        || file.starts_with('.')
        || file.ends_with('.')
        || file.contains("..")
        || file.contains(['/', '\\', ':', '\0'])
        || !file
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
    {
        return Err(ApiError(anyhow::anyhow!("Invalid filename '{file}'")));
    }
    Ok(file)
}

fn validate_safe_id<'a>(id: &'a str, label: &str) -> Result<&'a str, ApiError> {
    if id.is_empty()
        || id.len() > 128
        || id.starts_with('.')
        || id.contains("..")
        || id.contains(['/', '\\', ':', '\0'])
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(ApiError(anyhow::anyhow!("Invalid {label} '{id}'")));
    }
    Ok(id)
}

fn validate_map_name(map_name: &str) -> Result<String, ApiError> {
    if map_name.is_empty()
        || map_name.len() > 128
        || map_name.starts_with('.')
        || map_name.ends_with('.')
        || map_name.contains("..")
        || map_name.contains(['/', '\\', ':', '\0'])
        || !map_name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
    {
        return Err(ApiError(anyhow::anyhow!("Invalid map name '{map_name}'")));
    }
    let clean = sanitize_map_name(map_name);
    if clean.is_empty() || clean.starts_with('.') || clean.contains("..") {
        return Err(ApiError(anyhow::anyhow!("Invalid map name '{map_name}'")));
    }
    Ok(clean)
}

fn join_normal_segments(base_dir: &FsPath, segments: &[&str]) -> Result<PathBuf, ApiError> {
    let mut path = base_dir.to_path_buf();
    for seg in segments {
        if seg.is_empty() || *seg == "." || *seg == ".." {
            return Err(ApiError(anyhow::anyhow!("Invalid path segment '{seg}'")));
        }
        let mut comps = FsPath::new(seg).components();
        match (comps.next(), comps.next()) {
            (Some(Component::Normal(_)), None) => path.push(seg),
            _ => return Err(ApiError(anyhow::anyhow!("Invalid path segment '{seg}'"))),
        }
    }
    Ok(path)
}

fn resolve_existing_contained_file(
    base_dir: &FsPath,
    segments: &[&str],
    missing_msg: &str,
) -> Result<PathBuf, ApiError> {
    let candidate = join_normal_segments(base_dir, segments)?;
    let Ok(canon_base) = fs::canonicalize(base_dir) else {
        return Err(ApiError(anyhow::anyhow!("{missing_msg}")));
    };
    let Ok(canon_target) = fs::canonicalize(&candidate) else {
        return Err(ApiError(anyhow::anyhow!("{missing_msg}")));
    };
    if !canon_target.starts_with(&canon_base) || canon_target == canon_base {
        return Err(ApiError(anyhow::anyhow!("Path escapes allowed directory")));
    }
    if !canon_target.is_file() {
        return Err(ApiError(anyhow::anyhow!("{missing_msg}")));
    }
    Ok(canon_target)
}

fn read_contained_file(
    base_dir: &FsPath,
    segments: &[&str],
    missing_msg: &str,
) -> Result<Vec<u8>, ApiError> {
    let path = resolve_existing_contained_file(base_dir, segments, missing_msg)?;
    fs::read(&path).map_err(|_| anyhow::anyhow!("{missing_msg}").into())
}

fn read_optional_contained_file(base_dir: &FsPath, segments: &[&str]) -> Result<Vec<u8>, ApiError> {
    let candidate = join_normal_segments(base_dir, segments)?;
    let Ok(canon_base) = fs::canonicalize(base_dir) else {
        return Ok(Vec::new());
    };
    let Ok(canon_target) = fs::canonicalize(&candidate) else {
        return Ok(Vec::new());
    };
    if !canon_target.starts_with(&canon_base) || canon_target == canon_base {
        return Err(ApiError(anyhow::anyhow!("Path escapes allowed directory")));
    }
    Ok(fs::read(&canon_target).unwrap_or_default())
}

fn verify_contained_dir(base_dir: &FsPath, segments: &[&str]) -> Result<PathBuf, ApiError> {
    fs::create_dir_all(base_dir)?;
    let candidate = join_normal_segments(base_dir, segments)?;
    let canon_base = fs::canonicalize(base_dir)?;
    if candidate.exists() {
        let canon_target = fs::canonicalize(&candidate)?;
        if !canon_target.starts_with(&canon_base) {
            return Err(ApiError(anyhow::anyhow!("Path escapes allowed directory")));
        }
    }
    Ok(candidate)
}

#[derive(Debug)]
struct ApiError(anyhow::Error);

impl<E: Into<anyhow::Error>> From<E> for ApiError {
    fn from(err: E) -> Self {
        Self(err.into())
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        error!("API error: {:#}", self.0);
        (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": self.0.to_string() })),
        )
            .into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_safe_filenames_strictly() {
        assert_eq!(validate_safe_filename("0.png").unwrap(), "0.png");
        assert_eq!(validate_safe_filename("sky_bk-01.png").unwrap(), "sky_bk-01.png");

        for bad in [
            "",
            ".",
            "..",
            ".hidden",
            ".env",
            "foo..bar.png",
            "../secret.png",
            "..\\secret.png",
            "sub/0.png",
            "sub\\0.png",
            "C:0.png",
            "0.png.",
            "bad name.png",
            "bad\0.png",
        ] {
            let err = validate_safe_filename(bad);
            assert!(err.is_err(), "expected filename '{bad}' to be rejected");
            let resp = err.unwrap_err().into_response();
            assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
        }
    }

    #[test]
    fn validates_safe_ids_and_map_names_strictly() {
        assert_eq!(validate_safe_id("tempus-8882952", "run ID").unwrap(), "tempus-8882952");
        assert_eq!(validate_safe_id("local_1234", "demo key").unwrap(), "local_1234");
        assert!(validate_safe_id("..foo", "run ID").is_err());
        assert!(validate_safe_id("foo.bar", "run ID").is_err());
        assert!(validate_safe_id("foo/bar", "run ID").is_err());
        assert!(validate_safe_id("", "run ID").is_err());

        assert_eq!(validate_map_name("jump_odyssey").unwrap(), "jump_odyssey");
        assert_eq!(validate_map_name("jump_quba_v1.2").unwrap(), "jump_quba_v1.2");
        assert!(validate_map_name("..").is_err());
        assert!(validate_map_name(".hidden").is_err());
        assert!(validate_map_name("../jump_beef").is_err());
        assert!(validate_map_name("jump/beef").is_err());
        assert!(validate_map_name("jump\\beef").is_err());
        assert!(validate_map_name("jump..beef").is_err());
        assert!(validate_map_name("jump beef").is_err());
    }

    #[test]
    fn containment_reads_inside_base_and_rejects_escapes() {
        let root = std::env::temp_dir().join(format!(
            "syncview-path-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let maps_dir = root.join("maps");
        let tex_dir = maps_dir.join("jump_test").join("textures");
        fs::create_dir_all(&tex_dir).unwrap();
        fs::write(tex_dir.join("0.png"), b"png-bytes").unwrap();
        fs::write(root.join("outside.txt"), b"secret").unwrap();

        let bytes = read_contained_file(&maps_dir, &["jump_test", "textures", "0.png"], "missing")
            .expect("contained file should load");
        assert_eq!(bytes, b"png-bytes");

        assert!(read_contained_file(&maps_dir, &["..", "outside.txt"], "missing").is_err());
        assert!(read_contained_file(&maps_dir, &["jump_test", "textures", "missing.png"], "missing").is_err());

        let _ = fs::remove_dir_all(&root);
    }
}
