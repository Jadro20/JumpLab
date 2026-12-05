use std::fs;
use std::path::{Path, PathBuf};
use tracing::debug;

/// Attempts to locate the local Steam Team Fortress 2 `tf` directory by reading
/// Steam's `libraryfolders.vdf` across standard install roots.
pub fn detect_tf2_dir() -> Option<PathBuf> {
    let mut steam_roots: Vec<PathBuf> = Vec::new();

    #[cfg(target_os = "windows")]
    {
        steam_roots.push(PathBuf::from(r"C:\Program Files (x86)\Steam"));
        steam_roots.push(PathBuf::from(r"C:\Program Files\Steam"));
        for drive in ["C", "D", "E", "F", "G"] {
            steam_roots.push(PathBuf::from(format!(r"{drive}:\Steam")));
            steam_roots.push(PathBuf::from(format!(r"{drive}:\SteamLibrary")));
            steam_roots.push(PathBuf::from(format!(r"{drive}:\Games\Steam")));
        }
    }

    #[cfg(target_os = "linux")]
    {
        if let Some(home) = dirs::home_dir() {
            steam_roots.push(home.join(".local/share/Steam"));
            steam_roots.push(home.join(".steam/steam"));
            steam_roots.push(home.join(".var/app/com.valvesoftware.Steam/.local/share/Steam"));
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(home) = dirs::home_dir() {
            steam_roots.push(home.join("Library/Application Support/Steam"));
        }
    }

    let mut libraries: Vec<PathBuf> = Vec::new();

    for root in &steam_roots {
        if !root.exists() {
            continue;
        }
        libraries.push(root.clone());
        let vdf_path = root.join("steamapps").join("libraryfolders.vdf");
        if let Ok(content) = fs::read_to_string(&vdf_path) {
            for lib in parse_library_folders_vdf(&content) {
                if !libraries.contains(&lib) {
                    libraries.push(lib);
                }
            }
        }
    }

    let mut fallback_dir: Option<PathBuf> = None;

    for lib in libraries {
        let tf_dir = lib
            .join("steamapps")
            .join("common")
            .join("Team Fortress 2")
            .join("tf");
        if tf_dir.is_dir() {
            if is_valid_tf2_install(&tf_dir) {
                debug!("Detected real TF2 directory with VPKs at {}", tf_dir.display());
                return Some(tf_dir);
            }
            if fallback_dir.is_none() {
                fallback_dir = Some(tf_dir);
            }
        }
    }

    fallback_dir
}

/// Returns true if `tf_dir` contains TF2's actual VPK game content (not an empty leftover folder).
pub fn is_valid_tf2_install(tf_dir: &Path) -> bool {
    tf_dir.join("tf2_textures_dir.vpk").is_file() || tf_dir.join("tf2_misc_dir.vpk").is_file()
}

/// Parses Steam's Valve KeyValues `libraryfolders.vdf` to extract `"path"` values.
pub fn parse_library_folders_vdf(content: &str) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        let tokens = extract_quoted_tokens(trimmed);
        if tokens.len() >= 2 && tokens[0].eq_ignore_ascii_case("path") {
            let unescaped = tokens[1].replace("\\\\", "\\");
            paths.push(PathBuf::from(unescaped));
        }
    }
    paths
}

fn extract_quoted_tokens(line: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '"' {
            let mut s = String::new();
            while let Some(ch) = chars.next() {
                if ch == '\\' {
                    if let Some(next_ch) = chars.next() {
                        if next_ch == '"' {
                            s.push('"');
                        } else {
                            s.push('\\');
                            s.push(next_ch);
                        }
                    }
                } else if ch == '"' {
                    break;
                } else {
                    s.push(ch);
                }
            }
            tokens.push(s);
        }
    }
    tokens
}

/// Searches local Steam TF2 map directories and local cache for `{map_name}.bsp`.
pub fn find_local_bsp(
    map_name: &str,
    tf2_dir: Option<&Path>,
    bsp_cache_dir: &Path,
) -> Option<(PathBuf, &'static str)> {
    let clean = sanitize_map_name(map_name);
    let file_name = format!("{clean}.bsp");

    // 1. Local Steam TF2 directories
    if let Some(tf) = tf2_dir {
        let candidates = [
            tf.join("download").join("maps").join(&file_name),
            tf.join("maps").join(&file_name),
        ];
        for c in candidates {
            if c.is_file() {
                return Some((c, "steam"));
            }
        }
        // Also check tf/custom/*/maps/
        let custom_dir = tf.join("custom");
        if let Ok(entries) = fs::read_dir(&custom_dir) {
            for entry in entries.flatten() {
                let p = entry.path().join("maps").join(&file_name);
                if p.is_file() {
                    return Some((p, "steam"));
                }
            }
        }
    }

    // 2. Local SyncView BSP cache (verify magic so corrupt/HTML cache entries are re-downloaded)
    let cached = bsp_cache_dir.join(&file_name);
    if cached.is_file() && has_valid_bsp_or_bz2_header(&cached) {
        return Some((cached, "cache"));
    }

    None
}

fn has_valid_bsp_or_bz2_header(path: &Path) -> bool {
    use std::io::Read;
    let Ok(mut f) = fs::File::open(path) else {
        return false;
    };
    let mut head = [0u8; 4];
    if f.read_exact(&mut head).is_err() {
        return false;
    }
    &head == b"VBSP" || &head[0..3] == b"BZh"
}

/// Collects available TF2, HL2, and custom `_dir.vpk` / `.vpk` archives for material/texture resolution.
pub fn find_vpk_dirs(tf2_dir: Option<&Path>) -> Vec<PathBuf> {
    let Some(tf) = tf2_dir else {
        return Vec::new();
    };
    let mut vpks = Vec::new();
    // Custom VPKs take highest priority over stock VPKs
    let custom_dir = tf.join("custom");
    if let Ok(entries) = fs::read_dir(&custom_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("");
                if name.ends_with("_dir.vpk")
                    || (name.ends_with(".vpk") && !is_vpk_numbered_chunk(name))
                {
                    vpks.push(p);
                }
            }
        }
    }

    for name in ["tf2_textures_dir.vpk", "tf2_misc_dir.vpk"] {
        let p = tf.join(name);
        if p.is_file() {
            vpks.push(p);
        }
    }
    if let Some(game_root) = tf.parent() {
        let hl2 = game_root.join("hl2");
        for name in ["hl2_textures_dir.vpk", "hl2_misc_dir.vpk"] {
            let p = hl2.join(name);
            if p.is_file() {
                vpks.push(p);
            }
        }
    }
    vpks
}

/// Collects available TF2, HL2, and custom sound VPK archives (`tf2_sound_misc_dir.vpk`, etc.).
pub fn find_sound_vpks(tf2_dir: Option<&Path>) -> Vec<PathBuf> {
    let Some(tf) = tf2_dir else {
        return Vec::new();
    };
    let mut vpks = Vec::new();
    let custom_dir = tf.join("custom");
    if let Ok(entries) = fs::read_dir(&custom_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("");
                if name.ends_with("_dir.vpk")
                    || (name.ends_with(".vpk") && !is_vpk_numbered_chunk(name))
                {
                    vpks.push(p);
                }
            }
        }
    }
    for name in ["tf2_sound_misc_dir.vpk", "tf2_misc_dir.vpk"] {
        let p = tf.join(name);
        if p.is_file() {
            vpks.push(p);
        }
    }
    if let Some(game_root) = tf.parent() {
        let hl2 = game_root.join("hl2");
        let p = hl2.join("hl2_sound_misc_dir.vpk");
        if p.is_file() {
            vpks.push(p);
        }
    }
    vpks
}

/// Collects loose material search roots (tf/download, tf/custom/*, tf, hl2).
pub fn find_loose_asset_roots(tf2_dir: Option<&Path>) -> Vec<PathBuf> {
    let Some(tf) = tf2_dir else {
        return Vec::new();
    };
    let mut roots = Vec::new();
    let dl = tf.join("download");
    if dl.is_dir() {
        roots.push(dl);
    }
    let custom = tf.join("custom");
    if let Ok(entries) = fs::read_dir(&custom) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                roots.push(p);
            }
        }
    }
    roots.push(tf.to_path_buf());
    if let Some(game_root) = tf.parent() {
        let hl2 = game_root.join("hl2");
        if hl2.is_dir() {
            roots.push(hl2);
        }
    }
    roots
}

fn is_vpk_numbered_chunk(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".vpk") else {
        return false;
    };
    if let Some((_, tail)) = stem.rsplit_once('_') {
        return tail.len() == 3 && tail.chars().all(|c| c.is_ascii_digit());
    }
    false
}

pub fn sanitize_map_name(name: &str) -> String {
    let trimmed = name.trim();
    let base = trimmed.rsplit(['/', '\\']).next().unwrap_or("");
    let mut s = base;
    // Strip .bsp.bz2, .bz2, and .bsp suffixes case-insensitively
    let lower = s.to_ascii_lowercase();
    if lower.ends_with(".bsp.bz2") {
        s = &s[..s.len() - 8];
    } else if lower.ends_with(".bz2") {
        s = &s[..s.len() - 4];
    } else if lower.ends_with(".bsp") {
        s = &s[..s.len() - 4];
    }
    let filtered: String = s
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-' || *c == '.')
        .collect();
    let trimmed_dots = filtered.trim_matches('.');
    if trimmed_dots.is_empty() || trimmed_dots.contains("..") {
        return String::new();
    }
    trimmed_dots.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_steam_library_folders() {
        let vdf = r#"
"libraryfolders"
{
	"0"
	{
		"path"		"C:\\Program Files (x86)\\Steam"
	}
	"1"
	{
		"path"		"D:\\SteamLibrary"
	}
}
"#;
        let libs = parse_library_folders_vdf(vdf);
        assert_eq!(libs.len(), 2);
        assert_eq!(libs[0], PathBuf::from(r"C:\Program Files (x86)\Steam"));
        assert_eq!(libs[1], PathBuf::from(r"D:\SteamLibrary"));
    }

    #[test]
    fn sanitizes_bsp_and_bz2_map_names() {
        assert_eq!(sanitize_map_name("jump_purecio_b2.bsp.bz2"), "jump_purecio_b2");
        assert_eq!(sanitize_map_name("jump_purecio_b2.BSP"), "jump_purecio_b2");
        assert_eq!(sanitize_map_name("jump_purecio_b2.bz2"), "jump_purecio_b2");
        assert_eq!(sanitize_map_name("  jump_beef  "), "jump_beef");
        assert_eq!(sanitize_map_name(".."), "");
        assert_eq!(sanitize_map_name("../evil.bsp"), "evil");
    }
}
