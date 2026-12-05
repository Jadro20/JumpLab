use std::collections::HashMap;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Default)]
pub struct CosmeticItemMeta {
    pub hide_bodygroups: Vec<String>,
    pub model_player: Option<String>,
    pub model_per_class_basename: Option<String>,
    pub model_per_class: HashMap<String, String>,
}

impl CosmeticItemMeta {
    /// Resolves a fallback `.mdl` path for the given TF2 class (`"soldier"` or `"demo"`).
    pub fn resolve_model_path(&self, player_class: &str) -> Option<String> {
        let lower = player_class.to_ascii_lowercase();
        let cls = match lower.as_str() {
            "demoman" | "demo" => "demo",
            other => other,
        };
        if let Some(m) = self.model_per_class.get(cls).or_else(|| {
            if cls == "demo" {
                self.model_per_class.get("demoman")
            } else {
                None
            }
        }) {
            return Some(m.replace('\\', "/").to_ascii_lowercase());
        }
        if let Some(base) = &self.model_per_class_basename {
            return Some(
                base.replace("%s", cls)
                    .replace('\\', "/")
                    .to_ascii_lowercase(),
            );
        }
        self.model_player
            .as_ref()
            .map(|m| m.replace('\\', "/").to_ascii_lowercase())
    }
}

#[derive(Default)]
struct RawEntry {
    prefabs: Vec<String>,
    bodygroups: HashMap<String, bool>,
    model_player: Option<String>,
    model_per_class_basename: Option<String>,
    model_per_class: HashMap<String, String>,
}

pub struct ItemsGameDb {
    items: HashMap<i32, CosmeticItemMeta>,
}

impl ItemsGameDb {
    pub fn empty() -> Self {
        Self {
            items: HashMap::new(),
        }
    }

    pub fn load_from_tf_roots(loose_roots: &[std::path::PathBuf]) -> Self {
        for root in loose_roots {
            let p = root.join("scripts").join("items").join("items_game.txt");
            if p.is_file() {
                if let Ok(text) = fs::read_to_string(&p) {
                    return Self::parse(&text);
                }
            }
        }
        Self::empty()
    }

    #[allow(dead_code)]
    pub fn load_from_path(path: &Path) -> Self {
        match fs::read_to_string(path) {
            Ok(text) => Self::parse(&text),
            Err(_) => Self::empty(),
        }
    }

    pub fn get(&self, item_def_index: i32) -> Option<&CosmeticItemMeta> {
        self.items.get(&item_def_index)
    }

    /// Fast streaming KeyValues scanner extracting only `prefabs` and `items` metadata needed
    /// for cosmetic model fallback and authentic `player_bodygroups` hiding.
    pub fn parse(text: &str) -> Self {
        let mut prefabs: HashMap<String, RawEntry> = HashMap::new();
        let mut raw_items: Vec<(i32, RawEntry)> = Vec::new();

        // Simple stack of active block names inside top-level "items_game"
        let mut stack: Vec<String> = Vec::with_capacity(12);
        let mut pending_key: Option<String> = None;

        let mut cur_section = Section::None;
        let mut cur_prefab_name: Option<String> = None;
        let mut cur_item_id: Option<i32> = None;
        let mut cur_entry = RawEntry::default();

        for raw_line in text.lines() {
            let line = strip_kv_comment(raw_line).trim();
            if line.is_empty() {
                continue;
            }
            if line == "{" {
                let block_name = pending_key.take().unwrap_or_default();
                let depth = stack.len();
                stack.push(block_name.clone());
                // depth == 0: "items_game"
                // depth == 1: "prefabs" | "items" | ...
                // depth == 2: individual prefab name or item def id
                if depth == 1 {
                    cur_section = match block_name.as_str() {
                        "prefabs" => Section::Prefabs,
                        "items" => Section::Items,
                        _ => Section::None,
                    };
                } else if depth == 2 {
                    match cur_section {
                        Section::Prefabs => {
                            cur_prefab_name = Some(block_name);
                            cur_entry = RawEntry::default();
                        }
                        Section::Items => {
                            cur_item_id = block_name.parse::<i32>().ok();
                            cur_entry = RawEntry::default();
                        }
                        Section::None => {}
                    }
                }
                continue;
            }
            if line == "}" {
                pending_key = None;
                let popped_depth = stack.len().saturating_sub(1);
                stack.pop();
                if popped_depth == 2 {
                    match cur_section {
                        Section::Prefabs => {
                            if let Some(name) = cur_prefab_name.take() {
                                prefabs.insert(name, std::mem::take(&mut cur_entry));
                            }
                        }
                        Section::Items => {
                            if let Some(id) = cur_item_id.take() {
                                raw_items.push((id, std::mem::take(&mut cur_entry)));
                            }
                        }
                        Section::None => {}
                    }
                } else if popped_depth == 1 {
                    cur_section = Section::None;
                }
                continue;
            }

            let active = matches!(cur_section, Section::Prefabs | Section::Items)
                && (cur_prefab_name.is_some() || cur_item_id.is_some());

            let (k, v_opt) = parse_kv_pair(line);
            let Some(k) = k else {
                continue;
            };
            let k_lower = k.to_ascii_lowercase();

            if let Some(v) = v_opt {
                pending_key = None;
                if !active {
                    continue;
                }
                let depth = stack.len();
                if depth == 3 {
                    // Direct child of prefab/item block
                    match k_lower.as_str() {
                        "prefab" => {
                            cur_entry.prefabs = v
                                .split_whitespace()
                                .map(|s| s.to_ascii_lowercase())
                                .collect();
                        }
                        "model_player" => {
                            if !v.is_empty() {
                                cur_entry.model_player = Some(v.to_string());
                            }
                        }
                        _ => {}
                    }
                } else if depth == 4 && stack[3] == "model_player_per_class" {
                    if !v.is_empty() {
                        if k_lower == "basename" {
                            cur_entry.model_per_class_basename = Some(v.to_string());
                        } else {
                            cur_entry.model_per_class.insert(k_lower, v.to_string());
                        }
                    }
                } else if depth == 5
                    && stack[3] == "visuals"
                    && stack[4] == "player_bodygroups"
                {
                    let hide = v.trim() == "1";
                    cur_entry.bodygroups.insert(k_lower, hide);
                }
            } else {
                pending_key = Some(k_lower);
            }
        }

        // Resolve prefab inheritance into compact CosmeticItemMeta table
        let mut items = HashMap::with_capacity(raw_items.len());
        for (id, entry) in raw_items {
            let mut merged_bg: HashMap<String, bool> = HashMap::new();
            let mut model_player: Option<String> = None;
            let mut model_per_class_basename: Option<String> = None;
            let mut model_per_class: HashMap<String, String> = HashMap::new();

            for pref in &entry.prefabs {
                apply_prefab(
                    pref,
                    &prefabs,
                    &mut merged_bg,
                    &mut model_player,
                    &mut model_per_class_basename,
                    &mut model_per_class,
                    0,
                );
            }
            for (bg, hide) in entry.bodygroups {
                merged_bg.insert(bg, hide);
            }
            if entry.model_player.is_some() {
                model_player = entry.model_player;
            }
            if entry.model_per_class_basename.is_some() {
                model_per_class_basename = entry.model_per_class_basename;
            }
            for (cls, m) in entry.model_per_class {
                model_per_class.insert(cls, m);
            }

            let mut hide_bodygroups: Vec<String> = merged_bg
                .into_iter()
                .filter_map(|(bg, hide)| if hide { Some(bg) } else { None })
                .collect();
            hide_bodygroups.sort();

            if !hide_bodygroups.is_empty()
                || model_player.is_some()
                || model_per_class_basename.is_some()
                || !model_per_class.is_empty()
            {
                items.insert(
                    id,
                    CosmeticItemMeta {
                        hide_bodygroups,
                        model_player,
                        model_per_class_basename,
                        model_per_class,
                    },
                );
            }
        }

        Self { items }
    }
}

#[derive(Copy, Clone, PartialEq, Eq)]
enum Section {
    None,
    Prefabs,
    Items,
}

fn apply_prefab(
    name: &str,
    prefabs: &HashMap<String, RawEntry>,
    merged_bg: &mut HashMap<String, bool>,
    model_player: &mut Option<String>,
    model_per_class_basename: &mut Option<String>,
    model_per_class: &mut HashMap<String, String>,
    depth: usize,
) {
    if depth > 6 {
        return;
    }
    let Some(p) = prefabs.get(name) else {
        return;
    };
    for parent in &p.prefabs {
        apply_prefab(
            parent,
            prefabs,
            merged_bg,
            model_player,
            model_per_class_basename,
            model_per_class,
            depth + 1,
        );
    }
    for (bg, &hide) in &p.bodygroups {
        merged_bg.insert(bg.clone(), hide);
    }
    if p.model_player.is_some() {
        *model_player = p.model_player.clone();
    }
    if p.model_per_class_basename.is_some() {
        *model_per_class_basename = p.model_per_class_basename.clone();
    }
    for (cls, m) in &p.model_per_class {
        model_per_class.insert(cls.clone(), m.clone());
    }
}

fn strip_kv_comment(line: &str) -> &str {
    let mut in_quotes = false;
    let bytes = line.as_bytes();
    for i in 0..bytes.len() {
        if bytes[i] == b'"' {
            in_quotes = !in_quotes;
        } else if !in_quotes && bytes[i] == b'/' && i + 1 < bytes.len() && bytes[i + 1] == b'/' {
            return &line[..i];
        }
    }
    line
}

fn parse_kv_pair(line: &str) -> (Option<&str>, Option<&str>) {
    let mut parts: [Option<&str>; 2] = [None, None];
    let mut idx = 0usize;
    let bytes = line.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() && idx < 2 {
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        if bytes[i] == b'"' {
            i += 1;
            let start = i;
            while i < bytes.len() && bytes[i] != b'"' {
                i += 1;
            }
            parts[idx] = Some(&line[start..i]);
            idx += 1;
            if i < bytes.len() {
                i += 1;
            }
        } else {
            let start = i;
            while i < bytes.len() && !bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            parts[idx] = Some(&line[start..i]);
            idx += 1;
        }
    }
    (parts[0], parts[1])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_prefabs_bodygroups_and_models() {
        let sample = r#"
"items_game"
{
    "prefabs"
    {
        "hat"
        {
            "visuals"
            {
                "player_bodygroups"
                {
                    "hat" "1"
                }
            }
        }
    }
    "items"
    {
        "250"
        {
            "prefab" "hat"
            "model_player" "models/player/items/soldier/chief_rocketeer.mdl"
        }
        "30601"
        {
            "visuals"
            {
                "player_bodygroups"
                {
                    "grenades" "1"
                }
            }
            "model_player" "models/workshop/player/items/soldier/eotl_winter_coat/eotl_winter_coat.mdl"
        }
        "343"
        {
            "model_player_per_class"
            {
                "basename" "models/player/items/%s/professor_speks.mdl"
            }
        }
    }
}
"#;
        let db = ItemsGameDb::parse(sample);
        let chief = db.get(250).unwrap();
        assert_eq!(chief.hide_bodygroups, vec!["hat"]);
        assert_eq!(
            chief.resolve_model_path("soldier").as_deref(),
            Some("models/player/items/soldier/chief_rocketeer.mdl")
        );
        let coat = db.get(30601).unwrap();
        assert_eq!(coat.hide_bodygroups, vec!["grenades"]);
        let speks = db.get(343).unwrap();
        assert!(speks.hide_bodygroups.is_empty());
        assert_eq!(
            speks.resolve_model_path("soldier").as_deref(),
            Some("models/player/items/soldier/professor_speks.mdl")
        );
    }
}
