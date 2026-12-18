use reqwest::header::{ACCEPT, ETAG, IF_NONE_MATCH, LOCATION, USER_AGENT};
use reqwest::redirect::Policy;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tracing::{debug, info};

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
const GITHUB_RELEASES_API: &str = "https://api.github.com/repos/Jadro20/JumpLab/releases/latest";
const GITHUB_RELEASES_LATEST_WEB: &str = "https://github.com/Jadro20/JumpLab/releases/latest";
const CACHE_TTL_SECS: u64 = 6 * 60 * 60; // 6 hours
const CACHE_FILENAME: &str = "update-check.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub release_name: Option<String>,
    pub release_url: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size_bytes: Option<u64>,
    pub published_at: Option<String>,
    pub highlights: Vec<String>,
    pub checked_at: Option<u64>,
    /// One of `"update-available"`, `"up-to-date"`, or `"offline"`.
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedRelease {
    checked_at: u64,
    etag: Option<String>,
    latest_version: String,
    release_name: String,
    release_url: String,
    download_url: Option<String>,
    asset_name: Option<String>,
    asset_size_bytes: Option<u64>,
    published_at: Option<String>,
    highlights: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
    size: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    name: Option<String>,
    html_url: Option<String>,
    published_at: Option<String>,
    body: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Parses a `major.minor.patch` semver triple from strings like `"v1.3.0"` or `"1.4.2-beta.1"`.
pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    let core = trimmed.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

/// Returns `true` strictly when `candidate` is a newer semver release than `current`.
pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    match (parse_semver(current), parse_semver(candidate)) {
        (Some(cur), Some(cand)) => cand > cur,
        _ => false,
    }
}

fn normalize_version(raw: &str) -> String {
    match parse_semver(raw) {
        Some((maj, min, pat)) => format!("{maj}.{min}.{pat}"),
        None => raw.trim().trim_start_matches(['v', 'V']).to_string(),
    }
}

fn pick_windows_zip_asset(assets: &[GithubAsset]) -> Option<&GithubAsset> {
    let zips: Vec<&GithubAsset> = assets
        .iter()
        .filter(|a| {
            let lower = a.name.to_ascii_lowercase();
            lower.ends_with(".zip") && !lower.ends_with(".sha256")
        })
        .collect();
    zips.iter()
        .copied()
        .find(|a| a.name.to_ascii_lowercase().contains("win64"))
        .or_else(|| zips.first().copied())
}

/// Extracts up to 5 concise, readable bullet points from GitHub release markdown notes.
pub fn extract_release_highlights(body: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut in_code_block = false;
    for raw_line in body.lines() {
        let line = raw_line.trim();
        if line.starts_with("```") {
            in_code_block = !in_code_block;
            continue;
        }
        if in_code_block || line.is_empty() {
            continue;
        }
        let bullet = line
            .strip_prefix("- ")
            .or_else(|| line.strip_prefix("* "))
            .or_else(|| line.strip_prefix("• "));
        let Some(content) = bullet else {
            continue;
        };
        let cleaned = strip_markdown_inline(content);
        if cleaned.len() < 8 {
            continue;
        }
        // Skip SHA-256 or quick-start boilerplate lines
        let lower = cleaned.to_ascii_lowercase();
        if lower.contains("sha-256")
            || lower.starts_with("download jumplab")
            || lower.starts_with("double-click jumplab")
        {
            continue;
        }
        let truncated = if cleaned.chars().count() > 140 {
            let mut s: String = cleaned.chars().take(137).collect();
            s.push('…');
            s
        } else {
            cleaned
        };
        out.push(truncated);
        if out.len() >= 5 {
            break;
        }
    }
    out
}

fn strip_markdown_inline(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        // Convert markdown links [text](url) -> text
        if chars[i] == '[' {
            if let Some(close_bracket) = chars[i + 1..].iter().position(|&c| c == ']') {
                let text_end = i + 1 + close_bracket;
                if text_end + 1 < chars.len() && chars[text_end + 1] == '(' {
                    if let Some(close_paren) = chars[text_end + 2..].iter().position(|&c| c == ')') {
                        for &ch in &chars[i + 1..text_end] {
                            if ch != '*' && ch != '`' {
                                out.push(ch);
                            }
                        }
                        i = text_end + 2 + close_paren + 1;
                        continue;
                    }
                }
            }
        }
        let ch = chars[i];
        if ch != '*' && ch != '`' && ch != '_' {
            out.push(ch);
        }
        i += 1;
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn cache_path(cache_dir: &Path) -> PathBuf {
    cache_dir.join(CACHE_FILENAME)
}

fn read_disk_cache(cache_dir: &Path) -> Option<CachedRelease> {
    let raw = fs::read_to_string(cache_path(cache_dir)).ok()?;
    serde_json::from_str(&raw).ok()
}

fn write_disk_cache(cache_dir: &Path, entry: &CachedRelease) {
    let _ = fs::create_dir_all(cache_dir);
    if let Ok(json) = serde_json::to_string_pretty(entry) {
        let _ = fs::write(cache_path(cache_dir), json);
    }
}

fn info_from_cached(cached: &CachedRelease, status_override: Option<&str>) -> UpdateInfo {
    let available = is_newer_version(CURRENT_VERSION, &cached.latest_version);
    let status = status_override
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            if available {
                "update-available".to_string()
            } else {
                "up-to-date".to_string()
            }
        });
    UpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: Some(cached.latest_version.clone()),
        update_available: available,
        release_name: Some(cached.release_name.clone()),
        release_url: cached.release_url.clone(),
        download_url: cached.download_url.clone(),
        asset_name: cached.asset_name.clone(),
        asset_size_bytes: cached.asset_size_bytes,
        published_at: cached.published_at.clone(),
        highlights: cached.highlights.clone(),
        checked_at: Some(cached.checked_at),
        status,
    }
}

fn offline_info(cached: Option<&CachedRelease>) -> UpdateInfo {
    if let Some(c) = cached {
        return info_from_cached(c, Some("offline"));
    }
    UpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: None,
        update_available: false,
        release_name: None,
        release_url: GITHUB_RELEASES_LATEST_WEB.to_string(),
        download_url: None,
        asset_name: None,
        asset_size_bytes: None,
        published_at: None,
        highlights: Vec::new(),
        checked_at: None,
        status: "offline".to_string(),
    }
}

fn preview_override_info() -> Option<UpdateInfo> {
    let raw = std::env::var("JUMPLAB_PREVIEW_UPDATE").ok()?;
    let ver = normalize_version(&raw);
    if parse_semver(&ver).is_none() {
        return None;
    }
    let available = is_newer_version(CURRENT_VERSION, &ver);
    let tag = format!("v{ver}");
    Some(UpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: Some(ver.clone()),
        update_available: available,
        release_name: Some(format!("JumpLab {tag}")),
        release_url: format!("https://github.com/Jadro20/JumpLab/releases/tag/{tag}"),
        download_url: Some(format!(
            "https://github.com/Jadro20/JumpLab/releases/download/{tag}/jumplab-{tag}-win64.zip"
        )),
        asset_name: Some(format!("jumplab-{tag}-win64.zip")),
        asset_size_bytes: Some(9_040_000),
        published_at: Some("2026-12-18T18:00:00Z".to_string()),
        highlights: vec![
            "Automatic GitHub update notifications with direct portable ZIP downloads.".to_string(),
            "Chams Studio with 20 live WebGL2 player shaders and universal Through-Walls X-Ray."
                .to_string(),
            "Auto Drone V4 motion profiles (Steady, Glide, Responsive) and seamless moving teleports."
                .to_string(),
        ],
        checked_at: Some(now_unix()),
        status: if available {
            "update-available".to_string()
        } else {
            "up-to-date".to_string()
        },
    })
}

/// Extracts a release tag from a GitHub `/releases/latest` redirect `Location` URL.
pub fn parse_tag_from_redirect_location(location: &str) -> Option<String> {
    let (_, tail) = location.rsplit_once("/releases/tag/")?;
    let tag = tail.split(['?', '#', '/']).next()?.trim();
    if tag.is_empty() || parse_semver(tag).is_none() {
        return None;
    }
    Some(tag.to_string())
}

async fn fetch_via_redirect_fallback(user_agent: &str) -> Option<CachedRelease> {
    let client = reqwest::Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(4))
        .build()
        .ok()?;
    let resp = client
        .head(GITHUB_RELEASES_LATEST_WEB)
        .header(USER_AGENT, user_agent)
        .send()
        .await
        .ok()?;
    let loc = resp.headers().get(LOCATION)?.to_str().ok()?;
    let tag = parse_tag_from_redirect_location(loc)?;
    let ver = normalize_version(&tag);
    let release_url = if loc.starts_with("http") {
        loc.to_string()
    } else {
        format!("https://github.com{loc}")
    };
    let asset_name = format!("jumplab-v{ver}-win64.zip");
    let download_url = format!(
        "https://github.com/Jadro20/JumpLab/releases/download/{tag}/{asset_name}"
    );
    Some(CachedRelease {
        checked_at: now_unix(),
        etag: None,
        latest_version: ver.clone(),
        release_name: format!("JumpLab v{ver}"),
        release_url,
        download_url: Some(download_url),
        asset_name: Some(asset_name),
        asset_size_bytes: None,
        published_at: None,
        highlights: Vec::new(),
    })
}

/// Checks GitHub Releases for a newer JumpLab version using ETag + 6-hour disk caching,
/// falling back gracefully to `/releases/latest` redirect when rate-limited, and never failing hard offline.
pub async fn check_for_updates(cache_dir: &Path, force: bool) -> UpdateInfo {
    if let Some(preview) = preview_override_info() {
        return preview;
    }

    let now = now_unix();
    let cached = read_disk_cache(cache_dir);
    if !force {
        if let Some(ref c) = cached {
            if now.saturating_sub(c.checked_at) < CACHE_TTL_SECS {
                return info_from_cached(c, None);
            }
        }
    }

    let user_agent = format!("JumpLab/{CURRENT_VERSION}");
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
    else {
        return offline_info(cached.as_ref());
    };

    let mut req = client
        .get(GITHUB_RELEASES_API)
        .header(USER_AGENT, &user_agent)
        .header(ACCEPT, "application/vnd.github+json");
    if let Some(ref etag) = cached.as_ref().and_then(|c| c.etag.clone()) {
        req = req.header(IF_NONE_MATCH, etag);
    }

    match req.send().await {
        Ok(resp) if resp.status() == reqwest::StatusCode::NOT_MODIFIED => {
            if let Some(mut c) = cached {
                c.checked_at = now;
                write_disk_cache(cache_dir, &c);
                return info_from_cached(&c, None);
            }
            offline_info(None)
        }
        Ok(resp) if resp.status().is_success() => {
            let etag = resp
                .headers()
                .get(ETAG)
                .and_then(|v| v.to_str().ok())
                .map(ToString::to_string);
            match resp.json::<GithubRelease>().await {
                Ok(rel) if !rel.draft && !rel.prerelease && parse_semver(&rel.tag_name).is_some() => {
                    let latest_version = normalize_version(&rel.tag_name);
                    let release_name = rel
                        .name
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or_else(|| format!("JumpLab v{latest_version}"));
                    let release_url = rel.html_url.unwrap_or_else(|| {
                        format!(
                            "https://github.com/Jadro20/JumpLab/releases/tag/{}",
                            rel.tag_name
                        )
                    });
                    let asset = pick_windows_zip_asset(&rel.assets);
                    let highlights = rel
                        .body
                        .as_deref()
                        .map(extract_release_highlights)
                        .unwrap_or_default();
                    let entry = CachedRelease {
                        checked_at: now,
                        etag,
                        latest_version,
                        release_name,
                        release_url,
                        download_url: asset.map(|a| a.browser_download_url.clone()),
                        asset_name: asset.map(|a| a.name.clone()),
                        asset_size_bytes: asset.and_then(|a| a.size),
                        published_at: rel.published_at,
                        highlights,
                    };
                    write_disk_cache(cache_dir, &entry);
                    let info = info_from_cached(&entry, None);
                    if info.update_available {
                        info!(
                            "Update available: JumpLab v{} (running v{}) — {}",
                            info.latest_version.as_deref().unwrap_or(""),
                            info.current_version,
                            info.release_url
                        );
                    }
                    info
                }
                Ok(_) => offline_info(cached.as_ref()),
                Err(err) => {
                    debug!("Failed to parse GitHub release JSON: {err}");
                    offline_info(cached.as_ref())
                }
            }
        }
        Ok(resp) => {
            debug!("GitHub release API returned {}, trying redirect fallback", resp.status());
            if let Some(fallback) = fetch_via_redirect_fallback(&user_agent).await {
                write_disk_cache(cache_dir, &fallback);
                return info_from_cached(&fallback, None);
            }
            offline_info(cached.as_ref())
        }
        Err(err) => {
            debug!("Update check skipped (offline/timeout): {err}");
            offline_info(cached.as_ref())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_compares_semver_versions() {
        assert_eq!(parse_semver("1.3.0"), Some((1, 3, 0)));
        assert_eq!(parse_semver("v1.4.2"), Some((1, 4, 2)));
        assert_eq!(parse_semver("V2.0.0-rc.1"), Some((2, 0, 0)));
        assert_eq!(parse_semver("not-a-version"), None);

        assert!(is_newer_version("1.3.0", "v1.3.1"));
        assert!(is_newer_version("1.3.0", "v1.4.0"));
        assert!(is_newer_version("1.9.9", "v2.0.0"));
        assert!(!is_newer_version("1.3.0", "v1.3.0"));
        assert!(!is_newer_version("1.3.0", "v1.2.9"));
        assert!(!is_newer_version("1.3.0", "invalid"));
    }

    #[test]
    fn picks_win64_zip_asset_over_checksum_files() {
        let assets = vec![
            GithubAsset {
                name: "jumplab-v1.4.0-win64.zip.sha256".into(),
                browser_download_url: "https://example.com/sha".into(),
                size: Some(90),
            },
            GithubAsset {
                name: "jumplab-v1.4.0-win64.zip".into(),
                browser_download_url: "https://example.com/zip".into(),
                size: Some(8_500_000),
            },
        ];
        let picked = pick_windows_zip_asset(&assets).expect("should find win64 zip");
        assert_eq!(picked.name, "jumplab-v1.4.0-win64.zip");
        assert_eq!(picked.size, Some(8_500_000));
    }

    #[test]
    fn extracts_clean_release_highlights_and_redirect_tag() {
        let md = r#"
## JumpLab v1.4.0
- **Chams Studio:** Added 20 live [WebGL2](https://example.com) shaders & `X-Ray` mode.
- Improved Auto Drone V4 smoothness on tight maps.
```
deadbeef jumplab-v1.4.0-win64.zip
```
- **SHA-256:** deadbeef
"#;
        let bullets = extract_release_highlights(md);
        assert_eq!(bullets.len(), 2);
        assert_eq!(
            bullets[0],
            "Chams Studio: Added 20 live WebGL2 shaders & X-Ray mode."
        );
        assert_eq!(
            bullets[1],
            "Improved Auto Drone V4 smoothness on tight maps."
        );

        assert_eq!(
            parse_tag_from_redirect_location("https://github.com/Jadro20/JumpLab/releases/tag/v1.4.0"),
            Some("v1.4.0".into())
        );
        assert_eq!(
            parse_tag_from_redirect_location("https://github.com/Jadro20/JumpLab/releases/tag/latest"),
            None
        );
    }
}
