use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_FASTDL_MIRRORS: &[&str] = &[
    "https://cdn.jumpacademy.tf/fastdl/maps",
    "http://tempus.site.nfoservers.com/server/maps",
    "https://main.fastdl.me/maps",
    "https://fastdl.serveme.tf/maps",
];

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub steam_tf2_path: Option<PathBuf>,
    pub fastdl_mirrors: Vec<String>,
    pub cache_dir: PathBuf,
    #[serde(default)]
    pub tempus_player_id: Option<u64>,
    #[serde(default)]
    pub tempus_player_name: Option<String>,
    #[serde(default = "default_true")]
    pub check_updates: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppConfigPatch {
    pub steam_tf2_path: Option<Option<PathBuf>>,
    pub fastdl_mirrors: Option<Vec<String>>,
    pub cache_dir: Option<PathBuf>,
    pub tempus_player_id: Option<Option<u64>>,
    pub tempus_player_name: Option<Option<String>>,
    pub check_updates: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub cache_dir: PathBuf,
    pub total_bytes: u64,
    pub cached_runs: usize,
    pub cached_maps: usize,
    pub cached_demos: usize,
}

impl Default for AppConfig {
    fn default() -> Self {
        let base = default_app_dir();
        Self {
            steam_tf2_path: crate::steam::detect_tf2_dir(),
            fastdl_mirrors: DEFAULT_FASTDL_MIRRORS.iter().map(|s| (*s).to_string()).collect(),
            cache_dir: base.join("cache"),
            tempus_player_id: None,
            tempus_player_name: None,
            check_updates: true,
        }
    }
}

pub fn default_app_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".tf2-syncview")
}

pub fn config_file_path() -> PathBuf {
    default_app_dir().join("config.json")
}

impl AppConfig {
    pub fn load_or_default() -> Self {
        let path = config_file_path();
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(mut cfg) = serde_json::from_str::<AppConfig>(&raw) {
                let needs_redetect = match &cfg.steam_tf2_path {
                    None => true,
                    Some(p) => !crate::steam::is_valid_tf2_install(p),
                };
                if needs_redetect {
                    if let Some(detected) = crate::steam::detect_tf2_dir() {
                        if crate::steam::is_valid_tf2_install(&detected)
                            || cfg.steam_tf2_path.is_none()
                        {
                            cfg.steam_tf2_path = Some(detected);
                            let _ = cfg.save();
                        }
                    }
                }
                let mut mutated = false;
                if cfg.fastdl_mirrors.is_empty() {
                    cfg.fastdl_mirrors = DEFAULT_FASTDL_MIRRORS.iter().map(|s| (*s).to_string()).collect();
                    mutated = true;
                } else {
                    // Auto-migrate stale/dead default FastDL URLs to working jump mirrors
                    let prev_len = cfg.fastdl_mirrors.len();
                    cfg.fastdl_mirrors.retain(|m| !m.contains("downloads.tf2jump.xyz"));
                    if cfg.fastdl_mirrors.len() != prev_len {
                        mutated = true;
                    }
                    let has_jump_mirror = cfg.fastdl_mirrors.iter().any(|m| {
                        m.contains("cdn.jumpacademy.tf") || m.contains("tempus.site.nfoservers.com")
                    });
                    if !has_jump_mirror {
                        let mut upgraded = vec![
                            "https://cdn.jumpacademy.tf/fastdl/maps".to_string(),
                            "http://tempus.site.nfoservers.com/server/maps".to_string(),
                        ];
                        upgraded.extend(cfg.fastdl_mirrors);
                        cfg.fastdl_mirrors = upgraded;
                        mutated = true;
                    }
                }
                if mutated {
                    let _ = cfg.save();
                }
                return cfg;
            }
        }
        let cfg = Self::default();
        let _ = cfg.save();
        cfg
    }

    pub fn save(&self) -> Result<()> {
        let path = config_file_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).context("create config directory")?;
        }
        let json = serde_json::to_string_pretty(self)?;
        fs::write(&path, json).with_context(|| format!("write {}", path.display()))?;
        Ok(())
    }

    pub fn apply_patch(&mut self, patch: AppConfigPatch) {
        if let Some(tf2) = patch.steam_tf2_path {
            self.steam_tf2_path = tf2;
        }
        if let Some(mirrors) = patch.fastdl_mirrors {
            self.fastdl_mirrors = mirrors
                .into_iter()
                .map(|m| m.trim().trim_end_matches('/').to_string())
                .filter(|m| !m.is_empty())
                .collect();
        }
        if let Some(cache_dir) = patch.cache_dir {
            self.cache_dir = cache_dir;
        }
        if let Some(pid) = patch.tempus_player_id {
            self.tempus_player_id = pid;
        }
        if let Some(pname) = patch.tempus_player_name {
            self.tempus_player_name = pname;
        }
        if let Some(check) = patch.check_updates {
            self.check_updates = check;
        }
    }

    pub fn runs_dir(&self) -> PathBuf {
        self.cache_dir.join("runs")
    }

    pub fn demos_dir(&self) -> PathBuf {
        self.cache_dir.join("demos")
    }

    pub fn maps_dir(&self) -> PathBuf {
        self.cache_dir.join("maps")
    }

    pub fn bsp_dir(&self) -> PathBuf {
        self.cache_dir.join("bsp")
    }

    pub fn models_dir(&self) -> PathBuf {
        self.cache_dir.join("models")
    }

    pub fn ensure_dirs(&self) -> Result<()> {
        fs::create_dir_all(self.runs_dir())?;
        fs::create_dir_all(self.demos_dir())?;
        fs::create_dir_all(self.maps_dir())?;
        fs::create_dir_all(self.bsp_dir())?;
        fs::create_dir_all(self.models_dir())?;
        Ok(())
    }

    pub fn cache_stats(&self) -> CacheStats {
        let total_bytes = dir_size(&self.cache_dir);
        let cached_runs = count_files_with_ext(&self.runs_dir(), "syncrun");
        let cached_demos = count_files_with_ext(&self.demos_dir(), "dem");
        let cached_maps = fs::read_dir(self.maps_dir())
            .map(|it| it.filter_map(|e| e.ok()).filter(|e| e.path().join("manifest.json").is_file()).count())
            .unwrap_or(0);
        CacheStats {
            cache_dir: self.cache_dir.clone(),
            total_bytes,
            cached_runs,
            cached_maps,
            cached_demos,
        }
    }
}

fn count_files_with_ext(dir: &Path, ext: &str) -> usize {
    fs::read_dir(dir)
        .map(|it| {
            it.filter_map(|e| e.ok())
                .filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some(ext))
                .count()
        })
        .unwrap_or(0)
}

fn dir_size(path: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    let mut sum = 0u64;
    for entry in entries.flatten() {
        let p = entry.path();
        if let Ok(meta) = entry.metadata() {
            if meta.is_dir() {
                sum += dir_size(&p);
            } else {
                sum += meta.len();
            }
        }
    }
    sum
}
