use crate::vpk::VpkCollection;
use crate::vtf_decode::decode_vtf;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use vbsp::Packfile;

#[derive(Debug, Default, Clone)]
pub struct ParsedVmt {
    pub shader: String,
    pub base_texture: Option<String>,
    pub include: Option<String>,
    pub translucent: bool,
    pub additive: bool,
    pub alpha_test: bool,
    pub alpha_test_reference: Option<f32>,
    pub no_cull: bool,
    pub nodraw: bool,
    pub is_water: bool,
    pub is_unlit: bool,
    pub color: Option<[f32; 3]>,
    pub fog_color: Option<[f32; 3]>,
}

/// Lightweight KeyValues parser for Source `.vmt` material files.
pub fn parse_vmt(text: &str) -> ParsedVmt {
    let mut out = ParsedVmt::default();

    // Strip UTF-8 BOM if present
    let clean_text = text.trim_start_matches('\u{feff}');

    for raw_line in clean_text.lines() {
        // Strip // comments outside quotes
        let line = strip_line_comment(raw_line).trim();
        if line.is_empty() || line == "{" || line == "}" {
            continue;
        }

        let tokens = tokenize_kv_line(line);
        if tokens.is_empty() {
            continue;
        }

        // First non-empty token before any key-value pair is the VMT shader name
        if out.shader.is_empty() && tokens.len() == 1 {
            out.shader = tokens[0].to_ascii_lowercase();
            if out.shader.starts_with("water") {
                out.is_water = true;
                out.translucent = true;
            } else if out.shader.starts_with("unlitgeneric") || out.shader.starts_with("unlittwotexture") {
                out.is_unlit = true;
            }
            continue;
        }

        if tokens.len() < 2 {
            continue;
        }
        let key = tokens[0].to_ascii_lowercase();
        let val = tokens[1].trim();

        match key.as_str() {
            "$basetexture"
            | "$basetexture2"
            | "$hdrbasetexture"
            | "$hdrcompressedtexture"
            | "$iris"
                if out.base_texture.is_none() =>
            {
                out.base_texture = Some(normalize_asset_subpath(val));
            }
            "include" => {
                out.include = Some(normalize_asset_subpath(val));
            }
            "$translucent" => {
                if val == "1" || val.eq_ignore_ascii_case("true") {
                    out.translucent = true;
                }
            }
            "$additive" => {
                if val == "1" || val.eq_ignore_ascii_case("true") {
                    out.translucent = true;
                    out.additive = true;
                }
            }
            "$alphatest" => {
                if val == "1" || val.eq_ignore_ascii_case("true") {
                    out.alpha_test = true;
                }
            }
            "$alphatestreference" => {
                if let Ok(v) = val.parse::<f32>() {
                    out.alpha_test_reference = Some(v.clamp(0.01, 0.99));
                }
            }
            "$nocull" => {
                if val == "1" || val.eq_ignore_ascii_case("true") {
                    out.no_cull = true;
                }
            }
            "$nodraw" | "%compilenodraw" | "%compiletrigger" | "%compilesky" => {
                if val == "1" || val.eq_ignore_ascii_case("true") {
                    out.nodraw = true;
                }
            }
            "$color" | "$color2" => {
                if let Some(rgb) = parse_vmt_color(val) {
                    out.color = Some(rgb);
                }
            }
            "$fogcolor" => {
                if let Some(rgb) = parse_vmt_color(val) {
                    out.fog_color = Some(rgb);
                }
            }
            _ => {}
        }
    }

    out
}

fn strip_line_comment(line: &str) -> &str {
    let mut in_quotes = false;
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'"' {
            in_quotes = !in_quotes;
        } else if !in_quotes && i + 1 < bytes.len() && bytes[i] == b'/' && bytes[i + 1] == b'/' {
            return &line[..i];
        }
        i += 1;
    }
    line
}

fn tokenize_kv_line(line: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut chars = line.chars().peekable();
    while let Some(&c) = chars.peek() {
        if c.is_whitespace() {
            chars.next();
            continue;
        }
        if c == '"' {
            chars.next();
            let mut s = String::new();
            for ch in chars.by_ref() {
                if ch == '"' {
                    break;
                }
                s.push(ch);
            }
            tokens.push(s);
        } else if c == '{' || c == '}' {
            chars.next();
        } else {
            let mut s = String::new();
            while let Some(&ch) = chars.peek() {
                if ch.is_whitespace() || ch == '"' || ch == '{' || ch == '}' {
                    break;
                }
                s.push(ch);
                chars.next();
            }
            if !s.is_empty() {
                tokens.push(s);
            }
        }
    }
    tokens
}

fn parse_vmt_color(val: &str) -> Option<[f32; 3]> {
    let is_brace = val.trim_start().starts_with('{');
    let inner = val.trim_matches(|c| c == '[' || c == ']' || c == '{' || c == '}' || c == ' ');
    let nums: Vec<f32> = inner
        .split_whitespace()
        .filter_map(|s| s.parse::<f32>().ok())
        .collect();
    if nums.len() >= 3 {
        let scale = if is_brace || nums.iter().any(|&v| v > 1.0) {
            1.0 / 255.0
        } else {
            1.0
        };
        Some([
            (nums[0] * scale).clamp(0.0, 1.0),
            (nums[1] * scale).clamp(0.0, 1.0),
            (nums[2] * scale).clamp(0.0, 1.0),
        ])
    } else {
        None
    }
}

fn normalize_asset_subpath(raw: &str) -> String {
    raw.trim()
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_ascii_lowercase()
}

/// Scans a ZIP archive's Central Directory (`PK\x01\x02`) to collect exact entry filenames
/// regardless of compression method (Store, Deflate, or LZMA).
fn list_zip_entry_names(zip_bytes: &[u8]) -> Vec<String> {
    let mut names = Vec::new();
    let len = zip_bytes.len();
    if len < 22 {
        return names;
    }

    // Find End of Central Directory (EOCD) signature PK\x05\x06 scanning backward
    let search_start = len.saturating_sub(65557);
    let mut eocd = None;
    for i in (search_start..=len - 22).rev() {
        if &zip_bytes[i..i + 4] == b"PK\x05\x06" {
            eocd = Some(i);
            break;
        }
    }
    let Some(eocd_off) = eocd else {
        return names;
    };

    let cd_size = u32::from_le_bytes(zip_bytes[eocd_off + 12..eocd_off + 16].try_into().unwrap()) as usize;
    let cd_offset = u32::from_le_bytes(zip_bytes[eocd_off + 16..eocd_off + 20].try_into().unwrap()) as usize;
    if cd_offset + cd_size > len {
        return names;
    }

    let mut pos = cd_offset;
    let end = cd_offset + cd_size;
    while pos + 46 <= end {
        if &zip_bytes[pos..pos + 4] != b"PK\x01\x02" {
            break;
        }
        let name_len = u16::from_le_bytes([zip_bytes[pos + 28], zip_bytes[pos + 29]]) as usize;
        let extra_len = u16::from_le_bytes([zip_bytes[pos + 30], zip_bytes[pos + 31]]) as usize;
        let comment_len = u16::from_le_bytes([zip_bytes[pos + 32], zip_bytes[pos + 33]]) as usize;
        if pos + 46 + name_len > end {
            break;
        }
        let name = String::from_utf8_lossy(&zip_bytes[pos + 46..pos + 46 + name_len]).into_owned();
        names.push(name);
        pos += 46 + name_len + extra_len + comment_len;
    }
    names
}

/// Case-insensitive asset resolver checking:
/// 1. Embedded BSP Pakfile (via `vbsp::Packfile` with LZMA + Deflate + Store support)
/// 2. Loose files under `tf/download/`, `tf/custom/*/`, `tf/`, `hl2/`
/// 3. Local Steam TF2 / HL2 / Custom VPK archives
pub struct AssetResolver<'a> {
    pack: Option<&'a Packfile>,
    pak_index: HashMap<String, String>,
    loose_roots: Vec<PathBuf>,
    vpks: VpkCollection,
}

impl<'a> AssetResolver<'a> {
    pub fn new(
        pack: &'a Packfile,
        pak_raw_bytes: Option<&[u8]>,
        loose_roots: Vec<PathBuf>,
        vpks: VpkCollection,
    ) -> Self {
        let mut pak_index = HashMap::new();
        if let Some(raw) = pak_raw_bytes {
            for exact in list_zip_entry_names(raw) {
                let norm = normalize_asset_subpath(&exact);
                pak_index.insert(norm, exact);
            }
        }
        Self {
            pack: Some(pack),
            pak_index,
            loose_roots,
            vpks,
        }
    }

    pub fn new_without_pack(loose_roots: Vec<PathBuf>, vpks: VpkCollection) -> Self {
        Self {
            pack: None,
            pak_index: HashMap::new(),
            loose_roots,
            vpks,
        }
    }

    pub fn read_asset(&self, relative_path: &str) -> Option<Vec<u8>> {
        let key = normalize_asset_subpath(relative_path);

        // 1. Embedded BSP Pakfile (supports Store, Deflate, AND LZMA!)
        if let Some(pack) = self.pack {
            if let Some(exact) = self.pak_index.get(&key) {
                if let Ok(Some(bytes)) = pack.get(exact) {
                    return Some(bytes);
                }
            } else if self.pak_index.is_empty() {
                if let Ok(Some(bytes)) = pack.get(&key) {
                    return Some(bytes);
                }
            }
        }

        // 2. Loose files on disk (tf/download/materials/..., tf/custom/*/materials/...)
        for root in &self.loose_roots {
            let p = root.join(&key);
            if p.is_file() {
                if let Ok(bytes) = fs::read(&p) {
                    return Some(bytes);
                }
            }
        }

        // 3. Local Steam TF2 / HL2 / Custom VPKs
        self.vpks.read_file(&key)
    }

    /// Fast existence check for a material `.vmt` (used to resolve MDL `cdmaterials` search dirs).
    pub fn has_material(&self, clean_mat: &str) -> bool {
        let key = format!("materials/{}.vmt", normalize_material_name(clean_mat));
        if self.pak_index.contains_key(&key) {
            return true;
        }
        for root in &self.loose_roots {
            if root.join(&key).is_file() {
                return true;
            }
        }
        self.vpks.contains_file(&key)
    }

    /// Resolves a BSP material name into its parsed VMT and optional VTF bytes.
    pub fn resolve_material(&self, mat_name: &str) -> (ParsedVmt, Option<Vec<u8>>) {
        let clean = normalize_material_name(mat_name);
        let mut vmt = self.read_vmt_recursive(&clean, 0);

        // If VMT wasn't found (or has no base texture/shader), try stripping `maps/<map>/...`
        // including `_wvt_patch` and `_<x>_<y>_<z>` cubemap patch suffixes.
        if vmt.base_texture.is_none() && !vmt.is_water && !vmt.is_unlit {
            if let Some(stripped) = strip_map_patch_prefix(&clean) {
                let fallback_vmt = self.read_vmt_recursive(&stripped, 0);
                if fallback_vmt.base_texture.is_some()
                    || fallback_vmt.is_water
                    || fallback_vmt.is_unlit
                    || fallback_vmt.color.is_some()
                {
                    vmt = fallback_vmt;
                }
            }
        }

        let mut vtf_candidates: Vec<String> = Vec::new();
        if let Some(bt) = &vmt.base_texture {
            let bt_clean = bt.trim_end_matches(".vtf").trim_start_matches("materials/");
            vtf_candidates.push(format!("materials/{bt_clean}.vtf"));
        }
        vtf_candidates.push(format!("materials/{clean}.vtf"));
        if let Some(stripped) = strip_map_patch_prefix(&clean) {
            vtf_candidates.push(format!("materials/{stripped}.vtf"));
        }

        for cand in vtf_candidates {
            if let Some(bytes) = self.read_asset(&cand) {
                return (vmt, Some(bytes));
            }
        }

        (vmt, None)
    }

    fn read_vmt_recursive(&self, clean_mat: &str, depth: u8) -> ParsedVmt {
        if depth > 4 {
            return ParsedVmt::default();
        }
        let norm = normalize_asset_subpath(clean_mat);
        let vmt_path = if norm.ends_with(".vmt") {
            if norm.starts_with("materials/") {
                norm
            } else {
                format!("materials/{norm}")
            }
        } else if norm.starts_with("materials/") {
            format!("{norm}.vmt")
        } else {
            format!("materials/{norm}.vmt")
        };

        let Some(bytes) = self.read_asset(&vmt_path) else {
            return ParsedVmt::default();
        };
        let text = String::from_utf8_lossy(&bytes);
        let mut parsed = parse_vmt(&text);

        if let Some(inc) = parsed.include.clone() {
            let parent = self.read_vmt_recursive(&inc, depth + 1);
            if parsed.base_texture.is_none() {
                parsed.base_texture = parent.base_texture;
            }
            if parsed.shader == "patch" || parsed.shader.is_empty() {
                parsed.shader = parent.shader;
            }
            parsed.translucent |= parent.translucent;
            parsed.additive |= parent.additive;
            parsed.alpha_test |= parent.alpha_test;
            if parsed.alpha_test_reference.is_none() {
                parsed.alpha_test_reference = parent.alpha_test_reference;
            }
            parsed.no_cull |= parent.no_cull;
            parsed.is_water |= parent.is_water;
            parsed.is_unlit |= parent.is_unlit;
            if parsed.color.is_none() {
                parsed.color = parent.color;
            }
            if parsed.fog_color.is_none() {
                parsed.fog_color = parent.fog_color;
            }
        }

        parsed
    }
}

pub fn normalize_material_name(name: &str) -> String {
    let s = normalize_asset_subpath(name);
    s.trim_start_matches("materials/")
        .trim_end_matches(".vmt")
        .to_string()
}

/// Strips VBSP auto-generated map patch wrappers:
/// - `maps/<mapname>/<real/path>_wvt_patch`
/// - `maps/<mapname>/<real/path>_<x>_<y>_<z>`
pub fn strip_map_patch_prefix(clean: &str) -> Option<String> {
    let rest = clean.strip_prefix("maps/")?;
    let (_map, after_map) = rest.split_once('/')?;

    if let Some(stripped) = after_map.strip_suffix("_wvt_patch") {
        return Some(stripped.to_string());
    }

    let mut parts: Vec<&str> = after_map.split('_').collect();
    if parts.len() > 3 {
        let tail = &parts[parts.len() - 3..];
        if tail.iter().all(|s| s.parse::<i32>().is_ok()) {
            parts.truncate(parts.len() - 3);
            return Some(parts.join("_"));
        }
    }
    Some(after_map.to_string())
}

/// Decodes a VTF byte buffer into RGBA8 pixels + dimensions (selecting highest mip <= 512px).
pub fn decode_vtf_to_rgba(vtf_bytes: Vec<u8>) -> Option<(u32, u32, Vec<u8>)> {
    decode_vtf(&vtf_bytes, 512)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_wvt_and_cubemap_patches() {
        assert_eq!(
            strip_map_patch_prefix("maps/jump_canyon_b1/swamp/nature/blenddirtswampgrass001_nodetail_wvt_patch"),
            Some("swamp/nature/blenddirtswampgrass001_nodetail".to_string())
        );
        assert_eq!(
            strip_map_patch_prefix("maps/jump_beef/concrete/wall001_-128_64_256"),
            Some("concrete/wall001".to_string())
        );
    }

    #[test]
    fn parses_water_and_unlit_vmts() {
        let water = parse_vmt(
            r#"
            "Water"
            {
                "$fogcolor" "{29 49 52}"
                "$normalmap" "water/tfwater001_normal"
            }
            "#,
        );
        assert!(water.is_water);
        assert!(water.translucent);
        assert!(water.fog_color.is_some());

        let light = parse_vmt(
            r#"
            "UnlitGeneric"
            {
                "$color" "[0.3 0.7 1.0]"
            }
            "#,
        );
        assert!(light.is_unlit);
        assert!(light.color.is_some());

        let feather = parse_vmt(
            r#"
            "VertexlitGeneric"
            {
                "$baseTexture" "models/player/items/soldier/eagle_blue.vtf"
                "$nocull" 1
                "$alphatest" "1"
                "$alphatestreference" ".4"
            }
            "#,
        );
        assert!(feather.no_cull);
        assert!(feather.alpha_test);
        assert_eq!(feather.alpha_test_reference, Some(0.4));
    }
}
