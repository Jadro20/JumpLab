use anyhow::{anyhow, Context, Result};
use bzip2::read::BzDecoder;
use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Write};
use std::path::Path;
use tracing::{info, warn};

const TEMPUS_API_BASE: &str = "https://tempus2.xyz/api/v0";

#[derive(Debug, Clone)]
pub struct TempusClient {
    http: Client,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordOverview {
    pub record_info: RecordInfo,
    pub demo_info: Option<DemoInfo>,
    pub player_info: Option<PlayerInfo>,
    pub zone_info: Option<ZoneInfo>,
    pub map_info: Option<MapInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordInfo {
    pub id: u64,
    #[serde(default)]
    pub duration: f64,
    #[serde(default)]
    pub class: u32,
    #[serde(default)]
    pub demo_id: Option<u64>,
    #[serde(default)]
    pub demo_start_tick: Option<i64>,
    #[serde(default)]
    pub demo_end_tick: Option<i64>,
    #[serde(default)]
    pub user_id: Option<u64>,
    #[serde(default)]
    pub zone_id: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DemoOverview {
    pub demo_info: DemoInfo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DemoInfo {
    pub id: u64,
    #[serde(default)]
    pub mapname: Option<String>,
    #[serde(default)]
    pub filename: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub server_id: Option<u64>,
    #[serde(default)]
    pub date: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerInfo {
    pub id: u64,
    pub name: String,
    #[serde(default)]
    pub steamid: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZoneInfo {
    pub id: u64,
    #[serde(rename = "type", default)]
    pub zone_type: Option<String>,
    #[serde(default)]
    pub zoneindex: Option<u32>,
    #[serde(default)]
    pub custom_name: Option<String>,
    #[serde(default)]
    pub map_id: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MapInfo {
    pub id: u64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub stage: String,
}

impl Default for TempusClient {
    fn default() -> Self {
        Self::new()
    }
}

impl TempusClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .user_agent(concat!("tf2-jump-syncview-local/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("build reqwest client");
        Self { http }
    }

    pub async fn get_record_overview(&self, record_id: u64) -> Result<RecordOverview> {
        let url = format!("{TEMPUS_API_BASE}/records/id/{record_id}/overview");
        let resp = self
            .http
            .get(&url)
            .send()
            .await
            .with_context(|| format!("GET {url}"))?;
        if !resp.status().is_success() {
            return Err(anyhow!(
                "Tempus API returned HTTP {} for record {}",
                resp.status(),
                record_id
            ));
        }
        let overview = resp
            .json::<RecordOverview>()
            .await
            .context("parse Tempus record overview JSON")?;
        Ok(overview)
    }

    pub async fn get_demo_overview(&self, demo_id: u64) -> Result<DemoOverview> {
        let url = format!("{TEMPUS_API_BASE}/demos/id/{demo_id}/overview");
        let resp = self
            .http
            .get(&url)
            .send()
            .await
            .with_context(|| format!("GET {url}"))?;
        if !resp.status().is_success() {
            return Err(anyhow!(
                "Tempus API returned HTTP {} for demo {}",
                resp.status(),
                demo_id
            ));
        }
        let overview = resp
            .json::<DemoOverview>()
            .await
            .context("parse Tempus demo overview JSON")?;
        Ok(overview)
    }

    pub fn build_proxy_request(
        &self,
        sub_path: &str,
        query: &[(String, String)],
    ) -> Result<reqwest::Request> {
        let clean = sub_path.trim_matches('/');
        if clean.is_empty()
            || clean.contains("..")
            || clean.contains('\\')
            || clean.contains('?')
            || clean.contains('#')
            || clean.bytes().any(|b| b.is_ascii_control())
            || clean
                .split('/')
                .any(|seg| seg.is_empty() || seg == "." || seg == "..")
        {
            return Err(anyhow!("Invalid Tempus API path '{sub_path}'"));
        }

        let url = format!("{TEMPUS_API_BASE}/{clean}");
        let mut req = self.http.get(&url);
        if !query.is_empty() {
            req = req.query(query);
        }
        let built = req.build().with_context(|| format!("build GET {url}"))?;
        if built.url().scheme() != "https"
            || built.url().host_str() != Some("tempus2.xyz")
            || !built.url().path().starts_with("/api/v0/")
        {
            return Err(anyhow!("Tempus proxy URL escaped allowed base"));
        }
        Ok(built)
    }

    pub async fn proxy_get(
        &self,
        sub_path: &str,
        query: &[(String, String)],
    ) -> Result<serde_json::Value> {
        let req = self.build_proxy_request(sub_path, query)?;
        let url_str = req.url().to_string();
        let resp = self
            .http
            .execute(req)
            .await
            .with_context(|| format!("GET {url_str}"))?;
        if !resp.status().is_success() {
            return Err(anyhow!(
                "Tempus API returned HTTP {} for {}",
                resp.status(),
                url_str
            ));
        }
        Ok(resp.json::<serde_json::Value>().await?)
    }

    /// Downloads a Tempus `.dem.zip` (or raw `.dem`) to `dest_dem_path`, streaming progress.
    pub async fn download_and_extract_demo<F>(
        &self,
        url: &str,
        dest_dem_path: &Path,
        mut on_progress: F,
    ) -> Result<()>
    where
        F: FnMut(DownloadProgress) + Send,
    {
        if dest_dem_path.is_file() {
            info!("Using cached demo {}", dest_dem_path.display());
            return Ok(());
        }

        if let Some(parent) = dest_dem_path.parent() {
            fs::create_dir_all(parent)?;
        }

        let is_zip = url.to_ascii_lowercase().ends_with(".zip");
        let tmp_path = dest_dem_path.with_extension(if is_zip { "dem.zip.part" } else { "dem.part" });

        on_progress(DownloadProgress {
            downloaded_bytes: 0,
            total_bytes: None,
            stage: "downloading_demo".to_string(),
        });

        let resp = self
            .http
            .get(url)
            .send()
            .await
            .with_context(|| format!("download demo from {url}"))?;
        if !resp.status().is_success() {
            return Err(anyhow!("Demo download failed: HTTP {} from {}", resp.status(), url));
        }

        let total = resp.content_length();
        let mut downloaded: u64 = 0;
        let mut last_reported: u64 = 0;

        {
            let file = File::create(&tmp_path)
                .with_context(|| format!("create {}", tmp_path.display()))?;
            let mut writer = BufWriter::with_capacity(256 * 1024, file);
            let mut stream = resp.bytes_stream();
            while let Some(chunk) = stream.next().await {
                let bytes = chunk.context("read demo stream chunk")?;
                writer.write_all(&bytes)?;
                downloaded += bytes.len() as u64;
                if downloaded - last_reported >= 512 * 1024 || total.is_some_and(|t| downloaded >= t) {
                    last_reported = downloaded;
                    on_progress(DownloadProgress {
                        downloaded_bytes: downloaded,
                        total_bytes: total,
                        stage: "downloading_demo".to_string(),
                    });
                }
            }
            writer.flush()?;
        }

        if is_zip {
            on_progress(DownloadProgress {
                downloaded_bytes: downloaded,
                total_bytes: total,
                stage: "extracting_demo".to_string(),
            });

            let tmp_clone = tmp_path.clone();
            let dest_clone = dest_dem_path.to_path_buf();
            tokio::task::spawn_blocking(move || extract_dem_from_zip(&tmp_clone, &dest_clone))
                .await
                .context("join unzip task")??;
            let _ = fs::remove_file(&tmp_path);
        } else {
            fs::rename(&tmp_path, dest_dem_path)?;
        }

        Ok(())
    }

    /// Tries downloading `{map_name}.bsp.bz2` or `.bsp` from FastDL mirrors.
    pub async fn download_bsp_from_fastdl<F>(
        &self,
        map_name: &str,
        mirrors: &[String],
        dest_bsp_path: &Path,
        mut on_progress: F,
    ) -> Result<()>
    where
        F: FnMut(DownloadProgress) + Send,
    {
        if dest_bsp_path.is_file() && file_starts_with(dest_bsp_path, b"VBSP") {
            return Ok(());
        }
        if let Some(parent) = dest_bsp_path.parent() {
            fs::create_dir_all(parent)?;
        }

        let clean = crate::steam::sanitize_map_name(map_name);
        let mut errors = Vec::new();

        for mirror in mirrors {
            let base = mirror.trim_end_matches('/');
            for (suffix, is_bz2) in [(".bsp.bz2", true), (".bsp", false)] {
                let url = format!("{base}/{clean}{suffix}");
                info!("Trying FastDL: {url}");
                let resp = match self.http.get(&url).send().await {
                    Ok(r) if r.status().is_success() => r,
                    Ok(r) => {
                        errors.push(format!("{url} -> HTTP {}", r.status()));
                        continue;
                    }
                    Err(e) => {
                        errors.push(format!("{url} -> {e}"));
                        continue;
                    }
                };

                let total = resp.content_length();
                let tmp_path = dest_bsp_path.with_extension(if is_bz2 { "bsp.bz2.part" } else { "bsp.part" });
                let mut downloaded = 0u64;
                let mut last_reported = 0u64;

                {
                    let file = File::create(&tmp_path)?;
                    let mut writer = BufWriter::with_capacity(256 * 1024, file);
                    let mut stream = resp.bytes_stream();
                    while let Some(chunk) = stream.next().await {
                        let bytes = chunk?;
                        writer.write_all(&bytes)?;
                        downloaded += bytes.len() as u64;
                        if downloaded - last_reported >= 256 * 1024 || total.is_some_and(|t| downloaded >= t) {
                            last_reported = downloaded;
                            on_progress(DownloadProgress {
                                downloaded_bytes: downloaded,
                                total_bytes: total,
                                stage: "downloading_bsp".to_string(),
                            });
                        }
                    }
                    writer.flush()?;
                }

                let actually_bz2 = is_bz2 || file_starts_with(&tmp_path, b"BZh");
                if actually_bz2 {
                    if !file_starts_with(&tmp_path, b"BZh") {
                        let _ = fs::remove_file(&tmp_path);
                        errors.push(format!("{url} -> not a bzip2 archive (likely HTML error page)"));
                        continue;
                    }
                    on_progress(DownloadProgress {
                        downloaded_bytes: downloaded,
                        total_bytes: total,
                        stage: "decompressing_bsp".to_string(),
                    });
                    let tmp_c = tmp_path.clone();
                    let dest_c = dest_bsp_path.to_path_buf();
                    let decomp_res = tokio::task::spawn_blocking(move || {
                        decompress_bz2(&tmp_c, &dest_c)
                    })
                    .await
                    .context("join bz2 task")?;
                    let _ = fs::remove_file(&tmp_path);
                    match decomp_res {
                        Ok(()) if file_starts_with(dest_bsp_path, b"VBSP") => return Ok(()),
                        Ok(()) => {
                            let _ = fs::remove_file(dest_bsp_path);
                            errors.push(format!("{url} -> decompressed payload is not a VBSP map"));
                            continue;
                        }
                        Err(e) => {
                            let _ = fs::remove_file(dest_bsp_path);
                            warn!("Failed decompressing {}: {e}", url);
                            errors.push(format!("{url} -> decompress failed: {e}"));
                            continue;
                        }
                    }
                } else {
                    if !file_starts_with(&tmp_path, b"VBSP") {
                        let _ = fs::remove_file(&tmp_path);
                        errors.push(format!("{url} -> response is not a VBSP map"));
                        continue;
                    }
                    fs::rename(&tmp_path, dest_bsp_path)?;
                    return Ok(());
                }
            }
        }

        Err(anyhow!(
            "Could not find {clean}.bsp locally or on any FastDL mirror ({})",
            errors.join("; ")
        ))
    }
}

fn extract_dem_from_zip(zip_path: &Path, dest_dem_path: &Path) -> Result<()> {
    let file = File::open(zip_path).with_context(|| format!("open {}", zip_path.display()))?;
    let mut archive = zip::ZipArchive::new(BufReader::new(file)).context("open demo zip")?;

    let mut dem_index = None;
    for i in 0..archive.len() {
        let entry = archive.by_index(i)?;
        if entry.name().to_ascii_lowercase().ends_with(".dem") {
            dem_index = Some(i);
            break;
        }
    }
    let idx = dem_index.ok_or_else(|| anyhow!("No .dem entry found inside zip archive"))?;
    let mut entry = archive.by_index(idx)?;

    let out_tmp = dest_dem_path.with_extension("dem.extracting");
    {
        let out_file = File::create(&out_tmp)?;
        let mut writer = BufWriter::with_capacity(512 * 1024, out_file);
        io::copy(&mut entry, &mut writer)?;
        writer.flush()?;
    }
    fs::rename(&out_tmp, dest_dem_path)?;
    Ok(())
}

fn file_starts_with(path: &Path, magic: &[u8]) -> bool {
    use std::io::Read;
    let Ok(mut f) = File::open(path) else {
        return false;
    };
    let mut buf = vec![0u8; magic.len()];
    f.read_exact(&mut buf).is_ok() && buf.as_slice() == magic
}

/// Accepts either raw `VBSP` bytes or bzip2-compressed `.bsp.bz2` bytes (`BZh`),
/// transparently decompressing if needed and validating the `VBSP` header.
pub fn decompress_bsp_bytes_if_needed(raw: &[u8]) -> Result<Vec<u8>> {
    use std::io::Read;
    if raw.starts_with(b"VBSP") {
        return Ok(raw.to_vec());
    }
    if raw.starts_with(b"BZh") {
        let mut decoder = BzDecoder::new(raw);
        let mut out = Vec::new();
        decoder
            .read_to_end(&mut out)
            .context("decompress .bsp.bz2 payload")?;
        if !out.starts_with(b"VBSP") {
            return Err(anyhow!("Decompressed .bz2 archive does not contain a Source VBSP map"));
        }
        return Ok(out);
    }
    Err(anyhow!(
        "Uploaded file is not a valid Source .bsp or .bsp.bz2 map (missing VBSP/BZh header)"
    ))
}

fn decompress_bz2(bz2_path: &Path, dest_bsp_path: &Path) -> Result<()> {
    let file = File::open(bz2_path)?;
    let mut decoder = BzDecoder::new(BufReader::with_capacity(256 * 1024, file));
    let out_tmp = dest_bsp_path.with_extension("bsp.extracting");
    {
        let out_file = File::create(&out_tmp)?;
        let mut writer = BufWriter::with_capacity(512 * 1024, out_file);
        io::copy(&mut decoder, &mut writer)?;
        writer.flush()?;
    }
    fs::rename(&out_tmp, dest_bsp_path)?;
    Ok(())
}

/// Converts Tempus class integer (`3` = Soldier, `4` = Demoman) to canonical string.
pub fn tempus_class_name(class_id: u32) -> &'static str {
    match class_id {
        3 => "soldier",
        4 => "demoman",
        _ => "unknown",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_encodes_query_parameters_safely() {
        let client = TempusClient::new();
        let req = client
            .build_proxy_request(
                "maps/name/jump_beef/zones/typeindex/map/1/records/list",
                &[
                    ("limit".to_string(), "50&injected=1".to_string()),
                    ("q".to_string(), "hello world#frag".to_string()),
                ],
            )
            .expect("valid proxy request");
        assert_eq!(
            req.url().as_str(),
            "https://tempus2.xyz/api/v0/maps/name/jump_beef/zones/typeindex/map/1/records/list?limit=50%26injected%3D1&q=hello+world%23frag"
        );
    }

    #[test]
    fn proxy_rejects_traversal_and_url_injection_paths() {
        let client = TempusClient::new();
        assert!(client.build_proxy_request("", &[]).is_err());
        assert!(client.build_proxy_request("../secret", &[]).is_err());
        assert!(client.build_proxy_request("maps/../../secret", &[]).is_err());
        assert!(client.build_proxy_request("maps/./list", &[]).is_err());
        assert!(client.build_proxy_request("maps\\list", &[]).is_err());
        assert!(client.build_proxy_request("maps/list?extra=1", &[]).is_err());
        assert!(client.build_proxy_request("maps/list#frag", &[]).is_err());
    }
}
