use crate::format::{
    ProjectileSample, ProjectileTrack, RunMetadata, SyncRun, WearableInfo, FLAG_ALIVE,
    FLAG_ATTACKING, FLAG_DUCKING, FLAG_IN_WATER, FLAG_JUMPING, FLAG_ON_GROUND,
    FLAG_SECONDARY_ATTACK, PROJ_KIND_OTHER, PROJ_KIND_PIPE, PROJ_KIND_ROCKET, PROJ_KIND_STICKY,
    WEAPON_AIR_STRIKE, WEAPON_BEGGARS_BAZOOKA, WEAPON_BLACK_BOX, WEAPON_COW_MANGLER,
    WEAPON_DIRECT_HIT, WEAPON_GRENADE_LAUNCHER, WEAPON_IRON_BOMBER, WEAPON_LIBERTY_LAUNCHER,
    WEAPON_LOCH_N_LOAD, WEAPON_LOOSE_CANNON, WEAPON_MARKET_GARDENER, WEAPON_MELEE,
    WEAPON_ORIGINAL, WEAPON_PANIC_ATTACK, WEAPON_QUICKIEBOMB, WEAPON_RESERVE_SHOOTER,
    WEAPON_ROCKET_JUMPER, WEAPON_ROCKET_LAUNCHER, WEAPON_SCOTTISH_RESISTANCE, WEAPON_SHOTGUN,
    WEAPON_STICKYBOMB, WEAPON_STICKY_JUMPER, WEAPON_UNKNOWN,
};
use anyhow::{anyhow, Context, Result};
use bitbuffer::BitRead;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tf_demo_parser::demo::data::{DemoTick, UserInfo};
use tf_demo_parser::demo::header::Header;
use tf_demo_parser::demo::message::packetentities::{PacketEntity, UpdateType};
use tf_demo_parser::demo::message::{Message, MessageType};
use tf_demo_parser::demo::packet::datatable::{ParseSendTable, ServerClass, ServerClassName};
use tf_demo_parser::demo::packet::message::MessagePacketMeta;
use tf_demo_parser::demo::packet::stringtable::StringTableEntry;
use tf_demo_parser::demo::packet::Packet;
use tf_demo_parser::demo::parser::analyser::Class;
use tf_demo_parser::demo::parser::{DemoHandler, MessageHandler, RawPacketStream};
use tf_demo_parser::demo::sendprop::SendPropIdentifier;
use tf_demo_parser::demo::vector::{Vector, VectorXY};
use tf_demo_parser::{Demo, ParserState};
use tracing::{debug, info};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoPlayerSummary {
    pub entity_id: u32,
    pub user_id: u32,
    pub name: String,
    pub steam_id: String,
    pub player_class: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoInspection {
    pub map_name: String,
    pub tick_rate: f32,
    pub total_ticks: i32,
    pub duration_seconds: f32,
    pub is_pov_demo: bool,
    pub client_name: String,
    pub players: Vec<DemoPlayerSummary>,
}

/// Default pre-run padding (~8.0 seconds at 66.67 Hz) so full prespeed setups
/// (sync rockets, sticky traps, spawn wallshots) before the start trigger are captured.
pub const DEFAULT_PRE_PADDING_TICKS: i32 = 534;

/// Default post-run padding (~3.0 seconds at 66.67 Hz) after crossing the finish trigger.
pub const DEFAULT_POST_PADDING_TICKS: i32 = 200;

#[derive(Debug, Clone)]
pub struct SliceRequest {
    pub run_id: String,
    pub source: String,
    pub record_id: Option<u64>,
    pub demo_id: Option<u64>,
    pub target_steam_id: Option<String>,
    pub target_player_name: Option<String>,
    pub target_entity_id: Option<u32>,
    pub run_start_tick: Option<i32>,
    pub run_end_tick: Option<i32>,
    pub pre_padding_ticks: i32,
    pub post_padding_ticks: i32,
    pub zone_type: Option<String>,
    pub zone_index: Option<u32>,
    pub duration_seconds: Option<f64>,
    pub player_class_hint: Option<String>,
}

impl Default for SliceRequest {
    fn default() -> Self {
        Self {
            run_id: "local-run".to_string(),
            source: "local".to_string(),
            record_id: None,
            demo_id: None,
            target_steam_id: None,
            target_player_name: None,
            target_entity_id: None,
            run_start_tick: None,
            run_end_tick: None,
            pre_padding_ticks: DEFAULT_PRE_PADDING_TICKS,
            post_padding_ticks: DEFAULT_POST_PADDING_TICKS,
            zone_type: None,
            zone_index: None,
            duration_seconds: None,
            player_class_hint: None,
        }
    }
}

/// Converts SteamID2 (`STEAM_0:Y:Z`), SteamID3 (`[U:1:A]`), or SteamID64 into a 32-bit account ID.
pub fn normalize_steam_account_id(raw: &str) -> Option<u32> {
    let s = raw.trim();
    if let Some(rest) = s.strip_prefix("[U:1:").and_then(|r| r.strip_suffix(']')) {
        return rest.parse::<u32>().ok();
    }
    if s.starts_with("STEAM_") {
        let mut parts = s.split(':');
        let _prefix = parts.next()?;
        let y: u32 = parts.next()?.parse().ok()?;
        let z: u32 = parts.next()?.parse().ok()?;
        return z.checked_mul(2)?.checked_add(y);
    }
    if let Ok(id64) = s.parse::<u64>() {
        const STEAM64_BASE: u64 = 76_561_197_960_265_728;
        if id64 > STEAM64_BASE {
            return u32::try_from(id64 - STEAM64_BASE).ok();
        }
        return u32::try_from(id64).ok();
    }
    None
}

fn class_to_str(c: Class) -> &'static str {
    match c {
        Class::Soldier => "soldier",
        Class::Demoman => "demoman",
        Class::Scout => "scout",
        Class::Pyro => "pyro",
        Class::Heavy => "heavy",
        Class::Engineer => "engineer",
        Class::Medic => "medic",
        Class::Sniper => "sniper",
        Class::Spy => "spy",
        Class::Other => "unknown",
    }
}

fn normalize_pitch(p: f32) -> f32 {
    let mut pitch = p % 360.0;
    if pitch > 180.0 {
        pitch -= 360.0;
    } else if pitch < -180.0 {
        pitch += 360.0;
    }
    pitch.clamp(-89.0, 89.0)
}

fn normalize_yaw(y: f32) -> f32 {
    let mut yaw = y % 360.0;
    if yaw > 180.0 {
        yaw -= 360.0;
    } else if yaw < -180.0 {
        yaw += 360.0;
    }
    yaw
}

/// Marks `flag` across `[event_tick, event_tick + duration_ticks]` on sorted `ticks`.
/// Falls back to the nearest sample within `duration_ticks` if no sample falls inside the window.
fn mark_flag_pulse_forward(
    ticks: &[i32],
    flags: &mut [u32],
    event_tick: i32,
    duration_ticks: i32,
    flag: u32,
) {
    if ticks.is_empty() || flags.len() < ticks.len() {
        return;
    }
    let idx = ticks.binary_search(&event_tick).unwrap_or_else(|i| i);
    let mut marked = false;
    let mut k = idx.saturating_sub(1);
    while k < ticks.len() && ticks[k] <= event_tick + duration_ticks {
        if ticks[k] >= event_tick {
            flags[k] |= flag;
            marked = true;
        }
        k += 1;
    }
    if !marked {
        let nearest = if idx >= ticks.len() {
            ticks.len() - 1
        } else if idx > 0 && (ticks[idx] - event_tick).abs() > (event_tick - ticks[idx - 1]).abs() {
            idx - 1
        } else {
            idx
        };
        if (ticks[nearest] - event_tick).abs() <= duration_ticks {
            flags[nearest] |= flag;
        }
    }
}

#[derive(Debug, Default, Clone)]
struct LivePlayer {
    entity_id: u32,
    user_id: u32,
    name: String,
    steam_id: String,
    account_id: Option<u32>,
    class: Class,
    origin: [f32; 3],
    eye_pitch: f32,
    eye_yaw: f32,
    velocity: [f32; 3],
    has_velocity_prop: bool,
    view_offset_z: f32,
    has_view_offset_prop: bool,
    tf_flags: u32,
    health: u16,
    life_state: u8,
    body_mask: u32,
    active_weapon_entity: Option<u32>,
    last_origin: Option<[f32; 3]>,
    last_tick: Option<i32>,
    seen_update: bool,
}

#[derive(Debug, Default, Clone)]
struct LiveWearable {
    owner_entity: Option<u32>,
    model_index: Option<i32>,
    item_def_index: i32,
    skin: i32,
    is_disguise: bool,
    nodraw: bool,
    attr_defs: HashMap<u32, i32>,
    attr_vals: HashMap<u32, u32>,
    unusual_effect: u32,
}

impl LiveWearable {
    fn resolve_unusual_effect(&mut self) {
        for (&def_idx, &def) in &self.attr_defs {
            // TF2 attribute 134 = "attach particle effect", 2041 = "attach particle effect static"
            if def != 134 && def != 2041 {
                continue;
            }
            // Pair with the nearest `m_iRawValue32` in the same `DT_ScriptCreatedAttribute` slot
            let mut best_val: Option<(u32, u32)> = None;
            for (&val_idx, &raw) in &self.attr_vals {
                let dist = val_idx.abs_diff(def_idx);
                if dist > 0 && dist <= 3 {
                    if best_val.map_or(true, |(bd, _)| dist < bd) {
                        best_val = Some((dist, raw));
                    }
                }
            }
            if let Some((_, raw)) = best_val {
                let as_f32 = f32::from_bits(raw);
                if as_f32.is_finite()
                    && (1.0..4096.0).contains(&as_f32)
                    && (as_f32 - as_f32.round()).abs() < 0.05
                {
                    self.unusual_effect = as_f32.round() as u32;
                    return;
                } else if (1..4096).contains(&raw) {
                    self.unusual_effect = raw;
                    return;
                }
            }
        }
    }
}

#[derive(Debug, Default, Clone)]
struct LiveWeapon {
    class_name: String,
    owner_entity: Option<u32>,
    clip1: u16,
    item_def_index: i32,
    next_primary_attack: f32,
    charge_begin_time: f32,
}

impl LiveWeapon {
    fn weapon_kind_id(&self) -> u16 {
        match self.item_def_index {
            // Rocket Launchers
            127 => return WEAPON_DIRECT_HIT,
            228 | 1085 => return WEAPON_BLACK_BOX,
            237 => return WEAPON_ROCKET_JUMPER,
            414 => return WEAPON_LIBERTY_LAUNCHER,
            441 => return WEAPON_COW_MANGLER,
            513 => return WEAPON_ORIGINAL,
            730 => return WEAPON_BEGGARS_BAZOOKA,
            1104 => return WEAPON_AIR_STRIKE,
            // Shotguns
            9 | 10 | 11 | 12 | 199 => return WEAPON_SHOTGUN,
            415 => return WEAPON_RESERVE_SHOOTER,
            1153 => return WEAPON_PANIC_ATTACK,
            // Grenade Launchers
            19 | 206 | 1007 => return WEAPON_GRENADE_LAUNCHER,
            308 => return WEAPON_LOCH_N_LOAD,
            996 => return WEAPON_LOOSE_CANNON,
            1151 => return WEAPON_IRON_BOMBER,
            // Stickybomb Launchers
            20 | 207 | 661 => return WEAPON_STICKYBOMB,
            130 => return WEAPON_SCOTTISH_RESISTANCE,
            265 => return WEAPON_STICKY_JUMPER,
            1150 => return WEAPON_QUICKIEBOMB,
            // Melee
            416 => return WEAPON_MARKET_GARDENER,
            _ => {}
        }
        let n = self.class_name.as_str();
        if n.contains("ParticleCannon") {
            WEAPON_COW_MANGLER
        } else if n.contains("DirectHit") {
            WEAPON_DIRECT_HIT
        } else if n.contains("AirStrike") {
            WEAPON_AIR_STRIKE
        } else if n.contains("RocketLauncher") {
            WEAPON_ROCKET_LAUNCHER
        } else if n.contains("PipebombLauncher") {
            WEAPON_STICKYBOMB
        } else if n == "CTFCannon" {
            WEAPON_LOOSE_CANNON
        } else if n.contains("GrenadeLauncher") {
            WEAPON_GRENADE_LAUNCHER
        } else if n.contains("Shotgun_Revenge") {
            WEAPON_PANIC_ATTACK
        } else if n.contains("Shotgun") {
            WEAPON_SHOTGUN
        } else if n.contains("Shovel") || n.contains("Bottle") || n.contains("Sword") || n.contains("Melee") {
            WEAPON_MELEE
        } else {
            WEAPON_UNKNOWN
        }
    }
}

fn is_sticky_weapon_id(weapon_id: u16) -> bool {
    matches!(
        weapon_id,
        WEAPON_STICKYBOMB | WEAPON_STICKY_JUMPER | WEAPON_SCOTTISH_RESISTANCE | WEAPON_QUICKIEBOMB
    )
}

fn is_non_projectile_weapon_id(weapon_id: u16) -> bool {
    matches!(
        weapon_id,
        WEAPON_SHOTGUN
            | WEAPON_RESERVE_SHOOTER
            | WEAPON_PANIC_ATTACK
            | WEAPON_MELEE
            | WEAPON_MARKET_GARDENER
    )
}

fn is_rocket_weapon_id(weapon_id: u16) -> bool {
    matches!(
        weapon_id,
        WEAPON_ROCKET_LAUNCHER
            | WEAPON_ORIGINAL
            | WEAPON_ROCKET_JUMPER
            | WEAPON_COW_MANGLER
            | WEAPON_BEGGARS_BAZOOKA
            | WEAPON_DIRECT_HIT
            | WEAPON_BLACK_BOX
            | WEAPON_LIBERTY_LAUNCHER
            | WEAPON_AIR_STRIKE
    )
}

fn is_grenade_weapon_id(weapon_id: u16) -> bool {
    matches!(
        weapon_id,
        WEAPON_GRENADE_LAUNCHER | WEAPON_IRON_BOMBER | WEAPON_LOOSE_CANNON | WEAPON_LOCH_N_LOAD
    )
}

fn classify_projectile_class(class_name: &str) -> u32 {
    if class_name.contains("Rocket") || class_name.contains("EnergyBall") {
        PROJ_KIND_ROCKET
    } else if class_name.contains("Pipebomb")
        || class_name.contains("Grenade")
        || class_name.contains("Cannonball")
    {
        PROJ_KIND_PIPE
    } else {
        PROJ_KIND_OTHER
    }
}

#[derive(Debug, Clone)]
struct LiveProjectile {
    entity_id: u32,
    kind: u32,
    owner_entity: Option<u32>,
    launcher_entity: Option<u32>,
    spawn_tick: i32,
    last_tick: i32,
    position: [f32; 3],
    samples: Vec<ProjectileSample>,
    belongs_to_target: bool,
    checked_ownership: bool,
}

struct DemoInspectorHandler {
    map_name: String,
    client_name: String,
    interval_per_tick: f32,
    total_ticks: i32,
    duration_seconds: f32,
    players: HashMap<u32, DemoPlayerSummary>,
    class_names: Vec<ServerClassName>,
    is_stv: bool,
}

impl Default for DemoInspectorHandler {
    fn default() -> Self {
        Self {
            map_name: String::new(),
            client_name: String::new(),
            interval_per_tick: 0.015,
            total_ticks: 0,
            duration_seconds: 0.0,
            players: HashMap::new(),
            class_names: Vec::new(),
            is_stv: false,
        }
    }
}

impl MessageHandler for DemoInspectorHandler {
    type Output = DemoInspection;

    fn does_handle(message_type: MessageType) -> bool {
        matches!(message_type, MessageType::ServerInfo | MessageType::PacketEntities)
    }

    fn handle_header(&mut self, header: &Header) {
        self.map_name = header.map.clone();
        self.client_name = header.nick.clone();
        self.total_ticks = header.ticks as i32;
        self.duration_seconds = header.duration;
        if header.nick.eq_ignore_ascii_case("SourceTV")
            || header.nick.to_ascii_lowercase().contains("tempus")
            || header.nick.to_ascii_lowercase().contains("stv")
        {
            self.is_stv = true;
        }
    }

    fn handle_data_tables(
        &mut self,
        _tables: &[ParseSendTable],
        server_classes: &[ServerClass],
        _parser_state: &ParserState,
    ) {
        self.class_names = server_classes.iter().map(|c| c.name.clone()).collect();
    }

    fn handle_string_entry(
        &mut self,
        table: &str,
        index: usize,
        entry: &StringTableEntry,
        _parser_state: &ParserState,
    ) {
        if table == "userinfo" {
            if let Ok(Some(ui)) = UserInfo::parse_from_string_table(
                index as u16,
                entry.text.as_deref(),
                entry.extra_data.as_ref().map(|d| d.data.clone()),
            ) {
                if ui.player_info.is_hl_tv != 0 {
                    self.is_stv = true;
                }
                if ui.player_info.is_fake_player != 0 || ui.player_info.is_hl_tv != 0 {
                    return;
                }
                let ent_id = u32::from(ui.entity_id);
                let summary = self.players.entry(ent_id).or_insert_with(|| DemoPlayerSummary {
                    entity_id: ent_id,
                    user_id: u32::from(ui.player_info.user_id),
                    name: ui.player_info.name.clone(),
                    steam_id: ui.player_info.steam_id.clone(),
                    player_class: "unknown".to_string(),
                });
                summary.name = ui.player_info.name;
                summary.steam_id = ui.player_info.steam_id;
                summary.user_id = u32::from(ui.player_info.user_id);
            }
        }
    }

    fn handle_message(&mut self, message: &Message, _tick: DemoTick, parser_state: &ParserState) {
        match message {
            Message::ServerInfo(info) => {
                if info.interval_per_tick > 0.0 {
                    self.interval_per_tick = info.interval_per_tick;
                }
                if info.stv {
                    self.is_stv = true;
                }
                if self.map_name.is_empty() {
                    self.map_name = info.map.clone();
                }
            }
            Message::PacketEntities(pe) => {
                for ent in &pe.entities {
                    let Some(cls) = self.class_names.get(usize::from(ent.server_class)) else {
                        continue;
                    };
                    if cls.as_str() == "CTFPlayerResource" {
                        for prop in ent.props(parser_state) {
                            if let Some((table_name, prop_name)) = prop.identifier.names() {
                                if table_name.as_str() == "m_iPlayerClass" {
                                    if let Ok(pid) = prop_name.as_str().parse::<u32>() {
                                        if let Some(p) = self.players.get_mut(&pid) {
                                            let c = Class::new(i64::try_from(&prop.value).unwrap_or_default());
                                            if c != Class::Other {
                                                p.player_class = class_to_str(c).to_string();
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    fn into_output(self, _state: &ParserState) -> Self::Output {
        let mut players: Vec<DemoPlayerSummary> = self.players.into_values().collect();
        players.sort_by_key(|p| p.entity_id);
        let tick_rate = if self.interval_per_tick > 0.0 {
            1.0 / self.interval_per_tick
        } else {
            66.666664
        };
        DemoInspection {
            map_name: self.map_name,
            tick_rate,
            total_ticks: self.total_ticks,
            duration_seconds: self.duration_seconds,
            is_pov_demo: !self.is_stv,
            client_name: self.client_name,
            players,
        }
    }
}

/// Fast inspection pass over a local `.dem` file (scans up to first ~5000 ticks for players).
pub fn inspect_demo(bytes: &[u8]) -> Result<DemoInspection> {
    let demo = Demo::new(bytes);
    let mut stream = demo.get_stream();
    let header = Header::read(&mut stream).context("read demo header")?;

    let mut handler = DemoHandler::with_analyser(DemoInspectorHandler::default());
    handler.handle_header(&header);

    let mut packets = RawPacketStream::new(stream);
    let mut message_packets_seen = 0usize;
    while let Some(packet) = packets.next(&handler.state_handler)? {
        let is_message = matches!(packet, Packet::Message(_));
        let tick = u32::from(packet.tick()) as i32;
        handler.handle_packet(packet)?;
        if is_message {
            message_packets_seen += 1;
            // For huge STV demos, scanning up to 15000 message packets gives player list fast
            if message_packets_seen > 15000 && tick > 15000 {
                break;
            }
        }
    }

    Ok(handler.into_output())
}

struct RunSlicerHandler {
    req: SliceRequest,
    target_account_id: Option<u32>,
    resolved_target_entity: Option<u32>,
    map_name: String,
    client_name: String,
    interval_per_tick: f32,
    is_stv: bool,
    slice_start_tick: i32,
    slice_end_tick: i32,
    current_tick: i32,
    recording_enabled: Arc<AtomicBool>,
    class_names: Vec<ServerClassName>,
    model_precache: HashMap<u32, String>,
    dynamic_models: HashMap<u32, String>,
    players: HashMap<u32, LivePlayer>,
    weapons: HashMap<u32, LiveWeapon>,
    wearables: HashMap<u32, LiveWearable>,
    recorded_wearables: HashMap<u32, LiveWearable>,
    active_projectiles: HashMap<u32, LiveProjectile>,
    finished_projectiles: Vec<ProjectileTrack>,
    recorded_attacks: Vec<(i32, u32)>,
    recorded_secondary_attacks: Vec<(i32, u32)>,
    recorded_decals: Vec<(i32, [f32; 3])>,
    last_weapon_clip: Option<u16>,
    last_next_attack: f32,

    // Recorded SoA buffers
    ticks: Vec<i32>,
    origin_x: Vec<f32>,
    origin_y: Vec<f32>,
    origin_z: Vec<f32>,
    eye_pitch: Vec<f32>,
    eye_yaw: Vec<f32>,
    vel_x: Vec<f32>,
    vel_y: Vec<f32>,
    vel_z: Vec<f32>,
    view_offset_z: Vec<f32>,
    flags: Vec<u32>,
    health: Vec<u16>,
    ammo_clip: Vec<u16>,
    active_weapon_id: Vec<u16>,
}

impl RunSlicerHandler {
    fn new(req: SliceRequest, recording_enabled: Arc<AtomicBool>) -> Self {
        let target_account_id = req
            .target_steam_id
            .as_deref()
            .and_then(normalize_steam_account_id);
        let slice_start_tick = req
            .run_start_tick
            .map(|t| (t - req.pre_padding_ticks).max(0))
            .unwrap_or(0);
        let slice_end_tick = req
            .run_end_tick
            .map(|t| t + req.post_padding_ticks)
            .unwrap_or(i32::MAX);
        Self {
            resolved_target_entity: req.target_entity_id,
            req,
            target_account_id,
            map_name: String::new(),
            client_name: String::new(),
            interval_per_tick: 0.015,
            is_stv: false,
            slice_start_tick,
            slice_end_tick,
            current_tick: 0,
            recording_enabled,
            class_names: Vec::new(),
            model_precache: HashMap::new(),
            dynamic_models: HashMap::new(),
            players: HashMap::new(),
            weapons: HashMap::new(),
            wearables: HashMap::new(),
            recorded_wearables: HashMap::new(),
            active_projectiles: HashMap::new(),
            finished_projectiles: Vec::new(),
            recorded_attacks: Vec::new(),
            recorded_secondary_attacks: Vec::new(),
            recorded_decals: Vec::new(),
            last_weapon_clip: None,
            last_next_attack: 0.0,
            ticks: Vec::with_capacity(4096),
            origin_x: Vec::with_capacity(4096),
            origin_y: Vec::with_capacity(4096),
            origin_z: Vec::with_capacity(4096),
            eye_pitch: Vec::with_capacity(4096),
            eye_yaw: Vec::with_capacity(4096),
            vel_x: Vec::with_capacity(4096),
            vel_y: Vec::with_capacity(4096),
            vel_z: Vec::with_capacity(4096),
            view_offset_z: Vec::with_capacity(4096),
            flags: Vec::with_capacity(4096),
            health: Vec::with_capacity(4096),
            ammo_clip: Vec::with_capacity(4096),
            active_weapon_id: Vec::with_capacity(4096),
        }
    }

    fn try_resolve_target(&mut self) {
        if self.resolved_target_entity.is_some() {
            return;
        }
        // 1. Match by normalized Steam account ID
        if let Some(acc) = self.target_account_id {
            if let Some(p) = self.players.values().find(|p| p.account_id == Some(acc)) {
                self.resolved_target_entity = Some(p.entity_id);
                debug!("Resolved target player '{}' (entity {}) by SteamID", p.name, p.entity_id);
                return;
            }
        }
        // 2. Match by exact/case-insensitive player name
        if let Some(target_name) = self.req.target_player_name.as_deref() {
            if let Some(p) = self
                .players
                .values()
                .find(|p| p.name.eq_ignore_ascii_case(target_name))
            {
                self.resolved_target_entity = Some(p.entity_id);
                debug!("Resolved target player '{}' (entity {}) by name", p.name, p.entity_id);
                return;
            }
        }
        // 3. In a POV demo with no explicit filter, match header client_name
        if !self.is_stv && !self.client_name.is_empty() {
            if let Some(p) = self
                .players
                .values()
                .find(|p| p.name.eq_ignore_ascii_case(&self.client_name))
            {
                self.resolved_target_entity = Some(p.entity_id);
                debug!("Resolved POV player '{}' (entity {})", p.name, p.entity_id);
                return;
            }
        }
        // 4. Fallback: first active player who has seen entity updates
        if self.target_account_id.is_none() && self.req.target_player_name.is_none() {
            if let Some(p) = self.players.values().find(|p| p.seen_update) {
                self.resolved_target_entity = Some(p.entity_id);
            }
        }
    }

    fn handle_player_ent(&mut self, entity: &PacketEntity, parser_state: &ParserState) {
        const HEALTH: SendPropIdentifier = SendPropIdentifier::new("DT_BasePlayer", "m_iHealth");
        const LIFE_STATE: SendPropIdentifier = SendPropIdentifier::new("DT_BasePlayer", "m_lifeState");
        const FLAGS: SendPropIdentifier = SendPropIdentifier::new("DT_BasePlayer", "m_fFlags");
        const VIEW_OFFSET_Z: SendPropIdentifier =
            SendPropIdentifier::new("DT_LocalPlayerExclusive", "m_vecViewOffset[2]");
        const VEL_X: SendPropIdentifier =
            SendPropIdentifier::new("DT_LocalPlayerExclusive", "m_vecVelocity[0]");
        const VEL_Y: SendPropIdentifier =
            SendPropIdentifier::new("DT_LocalPlayerExclusive", "m_vecVelocity[1]");
        const VEL_Z: SendPropIdentifier =
            SendPropIdentifier::new("DT_LocalPlayerExclusive", "m_vecVelocity[2]");
        const ACTIVE_WEAPON: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseCombatCharacter", "m_hActiveWeapon");
        const LOCAL_ORIGIN: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFLocalPlayerExclusive", "m_vecOrigin");
        const NON_LOCAL_ORIGIN: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFNonLocalPlayerExclusive", "m_vecOrigin");
        const LOCAL_ORIGIN_Z: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFLocalPlayerExclusive", "m_vecOrigin[2]");
        const NON_LOCAL_ORIGIN_Z: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFNonLocalPlayerExclusive", "m_vecOrigin[2]");
        const BASE_ORIGIN: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseEntity", "m_vecOrigin");
        const LOCAL_PITCH: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFLocalPlayerExclusive", "m_angEyeAngles[0]");
        const NON_LOCAL_PITCH: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFNonLocalPlayerExclusive", "m_angEyeAngles[0]");
        const LOCAL_YAW: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFLocalPlayerExclusive", "m_angEyeAngles[1]");
        const NON_LOCAL_YAW: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFNonLocalPlayerExclusive", "m_angEyeAngles[1]");
        const PLAYER_CLASS: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFPlayerClassShared", "m_iClass");
        const BODY_MASK: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseAnimating", "m_nBody");

        let ent_id = u32::from(entity.entity_index);
        let player = self.players.entry(ent_id).or_insert_with(|| LivePlayer {
            entity_id: ent_id,
            view_offset_z: 68.0,
            health: 200,
            ..Default::default()
        });
        player.seen_update = true;

        for prop in entity.props(parser_state) {
            match prop.identifier {
                HEALTH => {
                    player.health = i64::try_from(&prop.value).unwrap_or(0).clamp(0, u16::MAX as i64) as u16;
                }
                LIFE_STATE => {
                    player.life_state = i64::try_from(&prop.value).unwrap_or(0) as u8;
                }
                BODY_MASK => {
                    if let Ok(b) = i64::try_from(&prop.value) {
                        player.body_mask = b.max(0) as u32;
                    }
                }
                FLAGS => {
                    player.tf_flags = i64::try_from(&prop.value).unwrap_or(0) as u32;
                }
                VIEW_OFFSET_Z => {
                    if let Ok(v) = f32::try_from(&prop.value) {
                        player.view_offset_z = v;
                        if !self.is_stv {
                            player.has_view_offset_prop = true;
                        }
                    }
                }
                VEL_X => {
                    if let Ok(v) = f32::try_from(&prop.value) {
                        player.velocity[0] = v;
                        if !self.is_stv && v.abs() > 0.01 {
                            player.has_velocity_prop = true;
                        }
                    }
                }
                VEL_Y => {
                    if let Ok(v) = f32::try_from(&prop.value) {
                        player.velocity[1] = v;
                        if !self.is_stv && v.abs() > 0.01 {
                            player.has_velocity_prop = true;
                        }
                    }
                }
                VEL_Z => {
                    if let Ok(v) = f32::try_from(&prop.value) {
                        player.velocity[2] = v;
                        if !self.is_stv && v.abs() > 0.01 {
                            player.has_velocity_prop = true;
                        }
                    }
                }
                ACTIVE_WEAPON => {
                    if let Ok(h) = i64::try_from(&prop.value) {
                        let wep_ent = (h as u32) & 0x7FF;
                        if wep_ent != 0 && wep_ent != 0x7FF {
                            player.active_weapon_entity = Some(wep_ent);
                        }
                    }
                }
                LOCAL_ORIGIN | NON_LOCAL_ORIGIN => {
                    if let Ok(xy) = VectorXY::try_from(&prop.value) {
                        player.origin[0] = xy.x;
                        player.origin[1] = xy.y;
                    }
                }
                LOCAL_ORIGIN_Z | NON_LOCAL_ORIGIN_Z => {
                    if let Ok(z) = f32::try_from(&prop.value) {
                        player.origin[2] = z;
                    }
                }
                BASE_ORIGIN => {
                    if let Ok(v) = Vector::try_from(&prop.value) {
                        player.origin = [v.x, v.y, v.z];
                    }
                }
                LOCAL_PITCH | NON_LOCAL_PITCH => {
                    if let Ok(p) = f32::try_from(&prop.value) {
                        player.eye_pitch = normalize_pitch(p);
                    }
                }
                LOCAL_YAW | NON_LOCAL_YAW => {
                    if let Ok(y) = f32::try_from(&prop.value) {
                        player.eye_yaw = normalize_yaw(y);
                    }
                }
                PLAYER_CLASS => {
                    let c = Class::new(i64::try_from(&prop.value).unwrap_or_default());
                    if c != Class::Other {
                        player.class = c;
                    }
                }
                _ => {}
            }
        }
    }

    fn handle_weapon_ent(
        &mut self,
        entity: &PacketEntity,
        class_name: &str,
        parser_state: &ParserState,
    ) {
        const OWNER: SendPropIdentifier = SendPropIdentifier::new("DT_BaseCombatWeapon", "m_hOwner");
        const OWNER_ENT: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseEntity", "m_hOwnerEntity");
        const CLIP1: SendPropIdentifier =
            SendPropIdentifier::new("DT_LocalWeaponData", "m_iClip1");
        const NEXT_PRIMARY: SendPropIdentifier =
            SendPropIdentifier::new("DT_LocalActiveWeaponData", "m_flNextPrimaryAttack");
        const ITEM_DEF: SendPropIdentifier =
            SendPropIdentifier::new("DT_ScriptCreatedItem", "m_iItemDefinitionIndex");
        const CHARGE_BEGIN_PIPE: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFPipebombLauncher", "m_flChargeBeginTime");
        const CHARGE_BEGIN_LOCAL: SendPropIdentifier =
            SendPropIdentifier::new("DT_PipebombLauncherLocalData", "m_flChargeBeginTime");
        const CHARGE_BEGIN_CLS: SendPropIdentifier =
            SendPropIdentifier::new("CTFPipebombLauncher", "m_flChargeBeginTime");

        let ent_id = u32::from(entity.entity_index);
        if entity.update_type == UpdateType::Delete {
            self.weapons.remove(&ent_id);
            return;
        }
        let wep = self.weapons.entry(ent_id).or_insert_with(|| LiveWeapon {
            class_name: class_name.to_string(),
            ..Default::default()
        });
        if wep.class_name.is_empty() {
            wep.class_name = class_name.to_string();
        }
        for prop in entity.props(parser_state) {
            match prop.identifier {
                OWNER | OWNER_ENT => {
                    if let Ok(h) = i64::try_from(&prop.value) {
                        let idx = (h as u32) & 0x7FF;
                        if idx != 0 && idx != 0x7FF {
                            wep.owner_entity = Some(idx);
                        }
                    }
                }
                CLIP1 => {
                    if let Ok(c) = i64::try_from(&prop.value) {
                        wep.clip1 = c.clamp(0, u16::MAX as i64) as u16;
                    }
                }
                NEXT_PRIMARY => {
                    if let Ok(t) = f32::try_from(&prop.value) {
                        wep.next_primary_attack = t;
                    }
                }
                ITEM_DEF => {
                    if let Ok(id) = i64::try_from(&prop.value) {
                        wep.item_def_index = id as i32;
                    }
                }
                CHARGE_BEGIN_PIPE | CHARGE_BEGIN_LOCAL | CHARGE_BEGIN_CLS => {
                    if let Ok(t) = f32::try_from(&prop.value) {
                        wep.charge_begin_time = t;
                    }
                }
                _ => {
                    if let Some((_, pname)) = prop.identifier.names() {
                        if pname.as_str() == "m_flChargeBeginTime" {
                            if let Ok(t) = f32::try_from(&prop.value) {
                                wep.charge_begin_time = t;
                            }
                        }
                    }
                }
            }
        }
    }

    fn handle_wearable_ent(&mut self, entity: &PacketEntity, parser_state: &ParserState) {
        const OWNER_ENT: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseEntity", "m_hOwnerEntity");
        const MODEL_IDX: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseEntity", "m_nModelIndex");
        const EFFECTS: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseEntity", "m_fEffects");
        const SKIN: SendPropIdentifier = SendPropIdentifier::new("DT_BaseAnimating", "m_nSkin");
        const ITEM_DEF: SendPropIdentifier =
            SendPropIdentifier::new("DT_ScriptCreatedItem", "m_iItemDefinitionIndex");
        const DISGUISE: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFWearable", "m_bDisguiseWearable");
        const ATTR_DEF: SendPropIdentifier =
            SendPropIdentifier::new("DT_ScriptCreatedAttribute", "m_iAttributeDefinitionIndex");
        const ATTR_RAW_VAL: SendPropIdentifier =
            SendPropIdentifier::new("DT_ScriptCreatedAttribute", "m_iRawValue32");
        const ATTR_FL_VAL: SendPropIdentifier =
            SendPropIdentifier::new("DT_ScriptCreatedAttribute", "m_flValue");

        let ent_id = u32::from(entity.entity_index);
        if entity.update_type == UpdateType::Delete {
            self.wearables.remove(&ent_id);
            return;
        }
        let w = self.wearables.entry(ent_id).or_default();
        let mut touched_attrs = false;
        for prop in entity.props(parser_state) {
            match prop.identifier {
                OWNER_ENT => {
                    if let Ok(h) = i64::try_from(&prop.value) {
                        let idx = (h as u32) & 0x7FF;
                        if idx != 0 && idx != 0x7FF {
                            w.owner_entity = Some(idx);
                        }
                    }
                }
                MODEL_IDX => {
                    if let Ok(m) = i64::try_from(&prop.value) {
                        // Positive indices reference `modelprecache`; indices <= -2 reference
                        // `DynamicModels` via `(-2 - m) / 2` (Source dynamic model precache).
                        if m > 0 || m <= -2 {
                            w.model_index = Some(m as i32);
                        }
                    }
                }
                EFFECTS => {
                    if let Ok(fx) = i64::try_from(&prop.value) {
                        // EF_NODRAW = 0x20
                        w.nodraw = (fx & 0x20) != 0;
                    }
                }
                SKIN => {
                    if let Ok(s) = i64::try_from(&prop.value) {
                        w.skin = s as i32;
                    }
                }
                ITEM_DEF => {
                    if let Ok(id) = i64::try_from(&prop.value) {
                        w.item_def_index = id as i32;
                    }
                }
                DISGUISE => {
                    if let Ok(d) = i64::try_from(&prop.value) {
                        w.is_disguise = d != 0;
                    }
                }
                ATTR_DEF => {
                    if let Ok(def) = i64::try_from(&prop.value) {
                        w.attr_defs.insert(prop.index, def as i32);
                        touched_attrs = true;
                    }
                }
                ATTR_RAW_VAL => {
                    if let Ok(raw) = i64::try_from(&prop.value) {
                        w.attr_vals.insert(prop.index, raw as u32);
                        touched_attrs = true;
                    } else if let Ok(f) = f32::try_from(&prop.value) {
                        w.attr_vals.insert(prop.index, f.to_bits());
                        touched_attrs = true;
                    }
                }
                ATTR_FL_VAL => {
                    if let Ok(f) = f32::try_from(&prop.value) {
                        w.attr_vals.insert(prop.index, f.to_bits());
                        touched_attrs = true;
                    }
                }
                _ => {}
            }
        }
        if touched_attrs {
            w.resolve_unusual_effect();
        }
    }

    fn handle_projectile_ent(
        &mut self,
        entity: &PacketEntity,
        class_name: &str,
        parser_state: &ParserState,
    ) {
        const ROCKET_ORIGIN: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFBaseRocket", "m_vecOrigin");
        const GRENADE_ORIGIN: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFWeaponBaseGrenadeProj", "m_vecOrigin");
        const BASE_ORIGIN: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseEntity", "m_vecOrigin");
        const OWNER_ENT: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseEntity", "m_hOwnerEntity");
        const THROWER: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseGrenade", "m_hThrower");
        const LAUNCHER: SendPropIdentifier =
            SendPropIdentifier::new("DT_BaseProjectile", "m_hOriginalLauncher");
        const ROCKET_LAUNCHER: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFBaseRocket", "m_hLauncher");
        const PIPE_TYPE: SendPropIdentifier =
            SendPropIdentifier::new("DT_TFProjectile_Pipebomb", "m_iType");

        let ent_id = u32::from(entity.entity_index);
        if entity.update_type == UpdateType::Delete {
            self.finish_projectile(ent_id, true);
            return;
        }
        // If an entity index is reused for a newly spawned projectile without an explicit Delete,
        // flush the previous projectile first so the two trajectories never merge into a teleport jump.
        if entity.update_type == UpdateType::Enter && self.active_projectiles.contains_key(&ent_id) {
            self.finish_projectile(ent_id, true);
        }

        let default_kind = classify_projectile_class(class_name);

        let tick = self.current_tick;
        let proj = self
            .active_projectiles
            .entry(ent_id)
            .or_insert_with(|| LiveProjectile {
                entity_id: ent_id,
                kind: default_kind,
                owner_entity: None,
                launcher_entity: None,
                spawn_tick: tick,
                last_tick: tick,
                position: [0.0; 3],
                samples: Vec::with_capacity(64),
                belongs_to_target: false,
                checked_ownership: false,
            });

        for prop in entity.props(parser_state) {
            match prop.identifier {
                ROCKET_ORIGIN | GRENADE_ORIGIN | BASE_ORIGIN => {
                    if let Ok(v) = Vector::try_from(&prop.value) {
                        proj.position = [v.x, v.y, v.z];
                    }
                }
                OWNER_ENT | THROWER => {
                    if let Ok(h) = i64::try_from(&prop.value) {
                        let idx = (h as u32) & 0x7FF;
                        if idx != 0 && idx != 0x7FF {
                            proj.owner_entity = Some(idx);
                        }
                    }
                }
                LAUNCHER | ROCKET_LAUNCHER => {
                    if let Ok(h) = i64::try_from(&prop.value) {
                        let idx = (h as u32) & 0x7FF;
                        if idx != 0 && idx != 0x7FF {
                            proj.launcher_entity = Some(idx);
                        }
                    }
                }
                PIPE_TYPE => {
                    if let Ok(pt) = i64::try_from(&prop.value) {
                        // TF2: 0 = Grenade/Pipe, 1 = Stickybomb, 2 = RemoteDetonatePractice (Sticky Jumper)
                        proj.kind = if pt == 0 {
                            PROJ_KIND_PIPE
                        } else {
                            PROJ_KIND_STICKY
                        };
                    }
                }
                _ => {}
            }
        }
        proj.last_tick = tick;
    }

    fn finish_projectile(&mut self, ent_id: u32, detonated: bool) {
        if let Some(mut proj) = self.active_projectiles.remove(&ent_id) {
            // If a short-lived projectile was created and deleted before record_tick_snapshot
            // checked ownership, evaluate ownership immediately so point-blank shots aren't lost.
            if !proj.checked_ownership {
                if let Some(target_id) = self.resolved_target_entity {
                    let mut is_mine = proj.owner_entity == Some(target_id);
                    if !is_mine {
                        if let Some(launcher_id) = proj.launcher_entity {
                            if let Some(wep) = self.weapons.get(&launcher_id) {
                                if wep.owner_entity == Some(target_id) {
                                    is_mine = true;
                                }
                            }
                        }
                    }
                    proj.belongs_to_target = is_mine;
                    proj.checked_ownership = true;
                }
            }
            if proj.belongs_to_target {
                if proj.samples.is_empty() && proj.position != [0.0, 0.0, 0.0] {
                    proj.samples.push(ProjectileSample {
                        tick: proj.last_tick,
                        x: proj.position[0],
                        y: proj.position[1],
                        z: proj.position[2],
                    });
                }
                if !proj.samples.is_empty() {
                    self.finished_projectiles.push(ProjectileTrack {
                        entity_id: proj.entity_id,
                        kind: proj.kind,
                        spawn_tick: proj.spawn_tick,
                        end_tick: proj.last_tick,
                        detonation_pos: if detonated { Some(proj.position) } else { None },
                        samples: proj.samples,
                    });
                }
            }
        }
    }

    fn record_tick_snapshot(&mut self, tick: i32) {
        if !self.recording_enabled.load(Ordering::Relaxed)
            || tick < self.slice_start_tick
            || tick > self.slice_end_tick
        {
            return;
        }
        self.try_resolve_target();
        let Some(target_id) = self.resolved_target_entity else {
            return;
        };

        // Snapshot target player's equipped wearables observed during the active run
        for (&w_ent_id, w) in &self.wearables {
            if w.owner_entity == Some(target_id)
                && !w.is_disguise
                && !w.nodraw
                && (w.model_index.is_some() || w.item_def_index > 0)
            {
                self.recorded_wearables.insert(w_ent_id, w.clone());
            }
        }

        let Some(player) = self.players.get_mut(&target_id) else {
            return;
        };
        if !player.seen_update {
            return;
        }

        // Compute finite-difference velocity if netprop velocity wasn't transmitted (common in STV)
        let vel = if player.has_velocity_prop {
            player.velocity
        } else if let (Some(prev), Some(prev_tick)) = (player.last_origin, player.last_tick) {
            let dt_ticks = tick - prev_tick;
            if dt_ticks > 0 {
                let dt = dt_ticks as f32 * self.interval_per_tick;
                let dx = player.origin[0] - prev[0];
                let dy = player.origin[1] - prev[1];
                let dz = player.origin[2] - prev[2];
                let dist_sq = dx * dx + dy * dy + dz * dz;
                // Guard against teleport spikes (> 180 units/tick)
                if dist_sq < (180.0 * dt_ticks as f32).powi(2) {
                    [dx / dt, dy / dt, dz / dt]
                } else {
                    player.velocity
                }
            } else {
                player.velocity
            }
        } else {
            [0.0, 0.0, 0.0]
        };
        player.velocity = vel;
        player.last_origin = Some(player.origin);
        player.last_tick = Some(tick);

        let on_ground = (player.tf_flags & (1 << 0)) != 0;
        let ducking = (player.tf_flags & (1 << 1)) != 0;
        let in_water = (player.tf_flags & (1 << 10)) != 0;
        let alive = player.life_state == 0;

        let view_offset_z = if player.has_view_offset_prop {
            player.view_offset_z
        } else if ducking {
            45.0
        } else {
            68.0
        };

        let mut weapon_id = WEAPON_UNKNOWN;
        let mut ammo_clip = 0u16;
        let mut attacking = false;

        if let Some(wep_ent) = player.active_weapon_entity {
            if let Some(wep) = self.weapons.get(&wep_ent) {
                weapon_id = wep.weapon_kind_id();
                ammo_clip = wep.clip1;
                if let Some(prev_clip) = self.last_weapon_clip {
                    if wep.clip1 < prev_clip {
                        attacking = true;
                    }
                }
                if wep.next_primary_attack > self.last_next_attack + 0.001 {
                    attacking = true;
                    self.last_next_attack = wep.next_primary_attack;
                }
                if is_sticky_weapon_id(weapon_id) && wep.charge_begin_time > 0.0 {
                    attacking = true;
                }
                self.last_weapon_clip = Some(wep.clip1);
            }
        }

        let mut flags = 0u32;
        if on_ground {
            flags |= FLAG_ON_GROUND;
        }
        if ducking {
            flags |= FLAG_DUCKING;
        }
        if in_water {
            flags |= FLAG_IN_WATER;
        }
        if attacking {
            flags |= FLAG_ATTACKING;
        }
        if !on_ground && vel[2] > 180.0 {
            flags |= FLAG_JUMPING;
        }
        if alive {
            flags |= FLAG_ALIVE;
        }

        let player_origin = player.origin;
        let player_eye = [
            player_origin[0],
            player_origin[1],
            player_origin[2] + view_offset_z,
        ];

        self.ticks.push(tick);
        self.origin_x.push(player_origin[0]);
        self.origin_y.push(player_origin[1]);
        self.origin_z.push(player_origin[2]);
        self.eye_pitch.push(player.eye_pitch);
        self.eye_yaw.push(player.eye_yaw);
        self.vel_x.push(vel[0]);
        self.vel_y.push(vel[1]);
        self.vel_z.push(vel[2]);
        self.view_offset_z.push(view_offset_z);
        self.flags.push(flags);
        self.health.push(player.health);
        self.ammo_clip.push(ammo_clip);
        self.active_weapon_id.push(weapon_id);

        // Update projectile ownership & record samples for target player's projectiles
        for proj in self.active_projectiles.values_mut() {
            if !proj.checked_ownership {
                let mut is_mine = proj.owner_entity == Some(target_id);
                if !is_mine {
                    if let Some(launcher_id) = proj.launcher_entity {
                        if let Some(wep) = self.weapons.get(&launcher_id) {
                            if wep.owner_entity == Some(target_id) {
                                is_mine = true;
                            }
                        }
                    }
                }
                // Proximity fallback on spawn tick if owner handle wasn't set
                if !is_mine && proj.owner_entity.is_none() && (tick - proj.spawn_tick).abs() <= 2 {
                    let dx = proj.position[0] - player_eye[0];
                    let dy = proj.position[1] - player_eye[1];
                    let dz = proj.position[2] - player_eye[2];
                    if dx * dx + dy * dy + dz * dz < 80.0 * 80.0 {
                        is_mine = true;
                    }
                }
                if is_mine || proj.owner_entity.is_some() || (tick - proj.spawn_tick) > 3 {
                    proj.belongs_to_target = is_mine;
                    proj.checked_ownership = true;
                }
            }
            if proj.belongs_to_target {
                let pos = proj.position;
                if pos != [0.0, 0.0, 0.0] {
                    proj.samples.push(ProjectileSample {
                        tick,
                        x: pos[0],
                        y: pos[1],
                        z: pos[2],
                    });
                }
            }
        }
    }
}

impl MessageHandler for RunSlicerHandler {
    type Output = Result<SyncRun>;

    fn does_handle(message_type: MessageType) -> bool {
        matches!(
            message_type,
            MessageType::ServerInfo | MessageType::PacketEntities | MessageType::TempEntities
        )
    }

    fn handle_header(&mut self, header: &Header) {
        self.map_name = header.map.clone();
        self.client_name = header.nick.clone();
        if header.nick.eq_ignore_ascii_case("SourceTV")
            || header.nick.to_ascii_lowercase().contains("tempus")
            || header.nick.to_ascii_lowercase().contains("stv")
        {
            self.is_stv = true;
        }
    }

    fn handle_data_tables(
        &mut self,
        _tables: &[ParseSendTable],
        server_classes: &[ServerClass],
        _parser_state: &ParserState,
    ) {
        self.class_names = server_classes.iter().map(|c| c.name.clone()).collect();
    }

    fn handle_string_entry(
        &mut self,
        table: &str,
        index: usize,
        entry: &StringTableEntry,
        _parser_state: &ParserState,
    ) {
        if table == "modelprecache" {
            if let Some(text) = entry.text.as_deref() {
                if !text.is_empty() {
                    self.model_precache
                        .insert(index as u32, text.replace('\\', "/").to_ascii_lowercase());
                }
            }
            return;
        }
        if table == "DynamicModels" {
            if let Some(text) = entry.text.as_deref() {
                if !text.is_empty() {
                    self.dynamic_models
                        .insert(index as u32, text.replace('\\', "/").to_ascii_lowercase());
                }
            }
            return;
        }
        if table == "userinfo" {
            if let Ok(Some(ui)) = UserInfo::parse_from_string_table(
                index as u16,
                entry.text.as_deref(),
                entry.extra_data.as_ref().map(|d| d.data.clone()),
            ) {
                if ui.player_info.is_hl_tv != 0 {
                    self.is_stv = true;
                }
                let ent_id = u32::from(ui.entity_id);
                let acc = normalize_steam_account_id(&ui.player_info.steam_id);
                let p = self.players.entry(ent_id).or_insert_with(|| LivePlayer {
                    entity_id: ent_id,
                    view_offset_z: 68.0,
                    health: 200,
                    ..Default::default()
                });
                p.user_id = u32::from(ui.player_info.user_id);
                p.name = ui.player_info.name;
                p.steam_id = ui.player_info.steam_id;
                p.account_id = acc;
            }
        }
    }

    fn handle_packet_meta(
        &mut self,
        tick: DemoTick,
        _meta: &MessagePacketMeta,
        _parser_state: &ParserState,
    ) {
        self.current_tick = u32::from(tick) as i32;
    }

    fn handle_message(&mut self, message: &Message, tick: DemoTick, parser_state: &ParserState) {
        let tick_i32 = u32::from(tick) as i32;
        self.current_tick = tick_i32;

        match message {
            Message::ServerInfo(info) => {
                if info.interval_per_tick > 0.0 {
                    self.interval_per_tick = info.interval_per_tick;
                }
                if info.stv {
                    self.is_stv = true;
                } else if self.resolved_target_entity.is_none()
                    && self.target_account_id.is_none()
                    && self.req.target_player_name.is_none()
                {
                    self.resolved_target_entity = Some(info.player_slot as u32 + 1);
                }
                if self.map_name.is_empty() {
                    self.map_name = info.map.clone();
                }
            }
            Message::PacketEntities(pe) => {
                for entity in &pe.entities {
                    let Some(cls) = self.class_names.get(usize::from(entity.server_class)).cloned() else {
                        continue;
                    };
                    let cls_str = cls.as_str();
                    match cls_str {
                        "CTFPlayer" => self.handle_player_ent(entity, parser_state),
                        "CTFPlayerResource" => {
                            for prop in entity.props(parser_state) {
                                if let Some((tname, pname)) = prop.identifier.names() {
                                    if tname.as_str() == "m_iPlayerClass" {
                                        if let Ok(pid) = pname.as_str().parse::<u32>() {
                                            if let Some(p) = self.players.get_mut(&pid) {
                                                let c = Class::new(i64::try_from(&prop.value).unwrap_or_default());
                                                if c != Class::Other {
                                                    p.class = c;
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        s if s.starts_with("CTFProjectile_")
                            || s == "CTFGrenadePipebombProjectile" =>
                        {
                            self.handle_projectile_ent(entity, s, parser_state);
                        }
                        s if s.starts_with("CTF")
                            && (s.contains("Launcher")
                                || s.contains("Cannon")
                                || s.contains("Shotgun")
                                || s.contains("Shovel")
                                || s.contains("Bottle")
                                || s.contains("Weapon")
                                || s.contains("Sword")) =>
                        {
                            self.handle_weapon_ent(entity, s, parser_state);
                        }
                        s if s.starts_with("CTFWearable") => {
                            self.handle_wearable_ent(entity, parser_state);
                        }
                        _ => {}
                    }
                }

                for rem in &pe.removed_entities {
                    let id = u32::from(*rem);
                    self.finish_projectile(id, true);
                    self.weapons.remove(&id);
                    self.wearables.remove(&id);
                }

                self.record_tick_snapshot(tick_i32);
            }
            Message::TempEntities(te) => {
                if !self.recording_enabled.load(Ordering::Relaxed)
                    || tick_i32 < self.slice_start_tick - 12
                    || tick_i32 > self.slice_end_tick + 12
                {
                    return;
                }
                // Within a single TempEntitiesMessage, Source delta-compresses consecutive
                // events of the same class_id against the previous event's props.
                let mut prev_cid: Option<u16> = None;
                let mut anim_player: u32 = 0;
                let mut anim_event: i64 = 0;
                let mut decal_origin: [f32; 3] = [0.0; 3];

                for ev in &te.events {
                    let cid = u16::from(ev.class_id);
                    let Some(cls) = self.class_names.get(usize::from(cid)) else {
                        prev_cid = Some(cid);
                        continue;
                    };
                    let cls_str = cls.as_str();
                    if prev_cid != Some(cid) {
                        anim_player = 0;
                        anim_event = 0;
                        decal_origin = [0.0; 3];
                        prev_cid = Some(cid);
                    }
                    if cls_str == "CTEPlayerAnimEvent" {
                        for prop in &ev.props {
                            if let Some((_, pname)) = prop.identifier.names() {
                                match pname.as_str() {
                                    "m_hPlayer" => {
                                        if let Ok(h) = i64::try_from(&prop.value) {
                                            anim_player = (h as u32) & 0x7FF;
                                        }
                                    }
                                    "m_iEvent" => {
                                        if let Ok(e) = i64::try_from(&prop.value) {
                                            anim_event = e;
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        }
                        // PLAYERANIMEVENT_ATTACK_PRIMARY == 0, PLAYERANIMEVENT_ATTACK_SECONDARY == 1
                        if anim_player != 0 && anim_player != 0x7FF {
                            if anim_event == 0 {
                                self.recorded_attacks.push((tick_i32, anim_player));
                            } else if anim_event == 1 {
                                self.recorded_secondary_attacks.push((tick_i32, anim_player));
                            }
                        }
                    } else if cls_str == "CTEWorldDecal" {
                        for prop in &ev.props {
                            if let Some((_, pname)) = prop.identifier.names() {
                                if pname.as_str() == "m_vecOrigin" {
                                    if let Ok(v) = Vector::try_from(&prop.value) {
                                        decal_origin = [v.x, v.y, v.z];
                                    }
                                }
                            }
                        }
                        if decal_origin != [0.0; 3] {
                            self.recorded_decals.push((tick_i32, decal_origin));
                        }
                    }
                }
            }
            _ => {}
        }
    }

    fn into_output(mut self, _state: &ParserState) -> Self::Output {
        // Flush any projectiles still in flight at end of slice
        let remaining: Vec<u32> = self.active_projectiles.keys().copied().collect();
        for id in remaining {
            self.finish_projectile(id, false);
        }

        if self.ticks.is_empty() {
            return Err(anyhow!(
                "No player ticks extracted (target steam_id={:?}, name={:?}, range={}..{})",
                self.req.target_steam_id,
                self.req.target_player_name,
                self.slice_start_tick,
                self.slice_end_tick
            ));
        }

        let target_player = self
            .resolved_target_entity
            .and_then(|id| self.players.get(&id));

        let player_name = target_player
            .map(|p| p.name.clone())
            .filter(|s| !s.is_empty())
            .or_else(|| self.req.target_player_name.clone())
            .unwrap_or_else(|| "Player".to_string());

        let steam_id = target_player
            .map(|p| p.steam_id.clone())
            .filter(|s| !s.is_empty())
            .or_else(|| self.req.target_steam_id.clone())
            .unwrap_or_default();

        let player_class = target_player
            .map(|p| class_to_str(p.class).to_string())
            .filter(|c| c != "unknown")
            .or_else(|| self.req.player_class_hint.clone())
            .unwrap_or_else(|| "soldier".to_string());

        let tick_rate = if self.interval_per_tick > 0.0 {
            1.0 / self.interval_per_tick
        } else {
            66.666664
        };

        let start_tick = *self.ticks.first().unwrap();
        let end_tick = *self.ticks.last().unwrap();
        let run_start_tick = self.req.run_start_tick.unwrap_or(start_tick);
        let run_end_tick = self.req.run_end_tick.unwrap_or(end_tick);
        let duration_seconds = self
            .req
            .duration_seconds
            .unwrap_or_else(|| ((run_end_tick - run_start_tick).max(1) as f64) / (tick_rate as f64));

        self.finished_projectiles.sort_by_key(|p| p.spawn_tick);

        // Post-pass 0: Recover point-blank rockets/projectiles that spawned and detonated
        // between two STV snapshots (so no PacketEntity existed) using CTEPlayerAnimEvent
        // (`PLAYERANIMEVENT_ATTACK_PRIMARY`) + CTEWorldDecal explosion scorch coordinates.
        if let Some(target_id) = self.resolved_target_entity {
            let mut target_attacks: Vec<i32> = self
                .recorded_attacks
                .iter()
                .filter_map(|&(t, pid)| {
                    if pid == target_id && t >= start_tick && t <= end_tick {
                        Some(t)
                    } else {
                        None
                    }
                })
                .collect();
            target_attacks.sort_unstable();

            let mut used_decals = vec![false; self.recorded_decals.len()];
            let mut last_atk_tick = i32::MIN / 2;
            let mut synth_seq: u32 = 1;

            for atk_tick in target_attacks {
                if atk_tick - last_atk_tick <= 6 {
                    continue;
                }
                last_atk_tick = atk_tick;

                let idx = match self.ticks.binary_search(&atk_tick) {
                    Ok(i) => i,
                    Err(i) => i.min(self.ticks.len() - 1),
                };
                // Always mark FLAG_ATTACKING on primary fire ticks for recoil/shot HUD
                let lo = idx.saturating_sub(1);
                let hi = (idx + 2).min(self.ticks.len());
                for k in lo..hi {
                    if (self.ticks[k] - atk_tick).abs() <= 6 {
                        self.flags[k] |= FLAG_ATTACKING;
                    }
                }

                let wep_id = self.active_weapon_id[idx];
                if is_non_projectile_weapon_id(wep_id) {
                    continue;
                }

                // Already captured as a real replicated projectile entity?
                let already_has_proj = self
                    .finished_projectiles
                    .iter()
                    .any(|p| (p.spawn_tick - atk_tick).abs() <= 10);
                if already_has_proj {
                    continue;
                }

                let kind = if is_rocket_weapon_id(wep_id) {
                    PROJ_KIND_ROCKET
                } else if is_grenade_weapon_id(wep_id) {
                    PROJ_KIND_PIPE
                } else if is_sticky_weapon_id(wep_id) {
                    PROJ_KIND_STICKY
                } else if player_class == "demoman" || player_class == "demo" {
                    PROJ_KIND_STICKY
                } else {
                    PROJ_KIND_ROCKET
                };

                let eye = [
                    self.origin_x[idx],
                    self.origin_y[idx],
                    self.origin_z[idx] + self.view_offset_z[idx],
                ];

                // Match nearest unused world explosion scorch decal within [-2, +12] ticks & 520 HU
                let mut best_decal: Option<(usize, f32)> = None;
                for (di, &(dtick, dpos)) in self.recorded_decals.iter().enumerate() {
                    if used_decals[di] || dtick < atk_tick - 2 || dtick > atk_tick + 12 {
                        continue;
                    }
                    let dx = dpos[0] - eye[0];
                    let dy = dpos[1] - eye[1];
                    let dz = dpos[2] - eye[2];
                    let d2 = dx * dx + dy * dy + dz * dz;
                    if d2 <= 520.0 * 520.0 {
                        if best_decal.is_none_or(|(_, best_d2)| d2 < best_d2) {
                            best_decal = Some((di, d2));
                        }
                    }
                }

                let (det_pos, end_tick) = if let Some((di, _)) = best_decal {
                    used_decals[di] = true;
                    let (dtick, dpos) = self.recorded_decals[di];
                    (Some(dpos), dtick.max(atk_tick + 2))
                } else if kind == PROJ_KIND_ROCKET || kind == PROJ_KIND_PIPE {
                    // Project 44 HU forward along the player's aim vector for point-blank hit
                    let pitch = self.eye_pitch[idx].to_radians();
                    let yaw = self.eye_yaw[idx].to_radians();
                    let cp = pitch.cos();
                    let fwd = [cp * yaw.cos(), cp * yaw.sin(), -pitch.sin()];
                    let p = [
                        eye[0] + fwd[0] * 44.0,
                        eye[1] + fwd[1] * 44.0,
                        eye[2] + fwd[2] * 44.0,
                    ];
                    (Some(p), atk_tick + 2)
                } else {
                    (None, atk_tick + 2)
                };

                let mut samples = vec![ProjectileSample {
                    tick: atk_tick,
                    x: eye[0],
                    y: eye[1],
                    z: eye[2],
                }];
                if let Some(dp) = det_pos {
                    samples.push(ProjectileSample {
                        tick: end_tick,
                        x: dp[0],
                        y: dp[1],
                        z: dp[2],
                    });
                }

                self.finished_projectiles.push(ProjectileTrack {
                    entity_id: 0x8000_0000 | synth_seq,
                    kind,
                    spawn_tick: atk_tick,
                    end_tick,
                    detonation_pos: det_pos,
                    samples,
                });
                synth_seq += 1;
            }
            self.finished_projectiles.sort_by_key(|p| p.spawn_tick);

            // Mark FLAG_SECONDARY_ATTACK on PLAYERANIMEVENT_ATTACK_SECONDARY (m_iEvent == 1) ticks
            for &(sec_tick, pid) in &self.recorded_secondary_attacks {
                if pid == target_id && sec_tick >= start_tick && sec_tick <= end_tick {
                    mark_flag_pulse_forward(
                        &self.ticks,
                        &mut self.flags,
                        sec_tick,
                        6,
                        FLAG_SECONDARY_ATTACK,
                    );
                }
            }
        }

        // Post-pass 1: On STV demos (or when velocity stayed zero), derive smooth central-difference velocity
        let has_nonzero_vel = self
            .vel_x
            .iter()
            .zip(self.vel_y.iter())
            .any(|(x, y)| x.abs() + y.abs() > 1.0);
        if self.is_stv || !has_nonzero_vel {
            let n = self.ticks.len();
            let max_speed_sq = 5500.0f32 * 5500.0f32;
            for i in 0..n {
                let try_seg = |a: usize, b: usize| -> Option<[f32; 3]> {
                    let dt_ticks = self.ticks[b] - self.ticks[a];
                    if dt_ticks <= 0 {
                        return None;
                    }
                    let dt = dt_ticks as f32 / tick_rate;
                    let vx = (self.origin_x[b] - self.origin_x[a]) / dt;
                    let vy = (self.origin_y[b] - self.origin_y[a]) / dt;
                    let vz = (self.origin_z[b] - self.origin_z[a]) / dt;
                    if vx * vx + vy * vy + vz * vz <= max_speed_sq {
                        Some([vx, vy, vz])
                    } else {
                        None
                    }
                };
                let computed = if i > 0 && i + 1 < n {
                    match (try_seg(i - 1, i), try_seg(i, i + 1)) {
                        (Some(p), Some(q)) => [
                            0.5 * (p[0] + q[0]),
                            0.5 * (p[1] + q[1]),
                            0.5 * (p[2] + q[2]),
                        ],
                        (Some(p), None) => p,
                        (None, Some(q)) => q,
                        (None, None) => [0.0, 0.0, 0.0],
                    }
                } else if i + 1 < n {
                    try_seg(i, i + 1).unwrap_or([0.0, 0.0, 0.0])
                } else if i > 0 {
                    try_seg(i - 1, i).unwrap_or([0.0, 0.0, 0.0])
                } else {
                    [0.0, 0.0, 0.0]
                };
                self.vel_x[i] = computed[0];
                self.vel_y[i] = computed[1];
                self.vel_z[i] = computed[2];
            }
        }

        // Post-pass 2: Mark FLAG_ATTACKING around every spawned projectile tick so STV SHOT/recoil works,
        // and mark FLAG_SECONDARY_ATTACK for ~6 ticks (~90ms) at every sticky detonation tick.
        for proj in &self.finished_projectiles {
            let s_tick = proj.spawn_tick;
            let idx = self.ticks.binary_search(&s_tick).unwrap_or_else(|i| i);
            let lo = idx.saturating_sub(1);
            let hi = (idx + 2).min(self.ticks.len());
            for k in lo..hi {
                if (self.ticks[k] - s_tick).abs() <= 6 {
                    self.flags[k] |= FLAG_ATTACKING;
                }
            }

            if proj.kind == PROJ_KIND_STICKY && proj.detonation_pos.is_some() {
                mark_flag_pulse_forward(
                    &self.ticks,
                    &mut self.flags,
                    proj.end_tick,
                    6,
                    FLAG_SECONDARY_ATTACK,
                );
            }
        }

        let body_mask = target_player.map(|p| p.body_mask).unwrap_or(0);
        let mut cosmetics: Vec<WearableInfo> = Vec::new();
        let mut seen_cosmetic_keys = std::collections::HashSet::new();
        for w in self.recorded_wearables.values() {
            let model_path = w
                .model_index
                .and_then(|idx| {
                    if idx > 0 {
                        self.model_precache.get(&(idx as u32))
                    } else if idx <= -2 {
                        let dyn_idx = ((-2 - idx) / 2) as u32;
                        self.dynamic_models.get(&dyn_idx)
                    } else {
                        None
                    }
                })
                .cloned()
                .unwrap_or_default();
            if model_path.is_empty() && w.item_def_index <= 0 {
                continue;
            }
            // Skip invisible non-model entries or duplicate wearables
            if !model_path.is_empty() && !model_path.ends_with(".mdl") {
                continue;
            }
            let dedup_key = if !model_path.is_empty() {
                model_path.clone()
            } else {
                format!("def:{}", w.item_def_index)
            };
            if seen_cosmetic_keys.insert(dedup_key) {
                cosmetics.push(WearableInfo {
                    model_path,
                    item_def_index: w.item_def_index,
                    skin: w.skin,
                    unusual_effect: w.unusual_effect,
                });
            }
        }

        let metadata = RunMetadata {
            run_id: self.req.run_id,
            source: self.req.source,
            record_id: self.req.record_id,
            demo_id: self.req.demo_id,
            player_name,
            steam_id,
            player_class,
            map_name: self.map_name,
            zone_type: self.req.zone_type.unwrap_or_else(|| "map".to_string()),
            zone_index: self.req.zone_index.unwrap_or(1),
            tick_rate,
            start_tick,
            end_tick,
            run_start_tick,
            run_end_tick,
            duration_seconds,
            is_pov_demo: !self.is_stv,
            tick_count: self.ticks.len() as u32,
            projectile_count: self.finished_projectiles.len() as u32,
            body_mask,
            cosmetics,
            cosmetics_extracted: true,
            shots_extracted: true,
            unusuals_extracted: true,
        };

        info!(
            "Sliced run '{}' ({}) on {}: {} ticks, {} projectiles",
            metadata.run_id,
            metadata.player_name,
            metadata.map_name,
            metadata.tick_count,
            metadata.projectile_count
        );

        Ok(SyncRun {
            metadata,
            ticks: self.ticks,
            origin_x: self.origin_x,
            origin_y: self.origin_y,
            origin_z: self.origin_z,
            eye_pitch: self.eye_pitch,
            eye_yaw: self.eye_yaw,
            vel_x: self.vel_x,
            vel_y: self.vel_y,
            vel_z: self.vel_z,
            view_offset_z: self.view_offset_z,
            flags: self.flags,
            health: self.health,
            ammo_clip: self.ammo_clip,
            active_weapon_id: self.active_weapon_id,
            projectiles: self.finished_projectiles,
        })
    }
}

/// Parses a TF2 `.dem` byte slice in a single streaming pass and early-exits right after `end_tick + padding`.
pub fn slice_demo(bytes: &[u8], req: SliceRequest) -> Result<SyncRun> {
    let demo = Demo::new(bytes);
    let mut stream = demo.get_stream();
    let header = Header::read(&mut stream).context("read demo header")?;

    let stop_after_tick = req
        .run_end_tick
        .map(|t| t + req.post_padding_ticks + 5)
        .unwrap_or(i32::MAX);

    let recording_enabled = Arc::new(AtomicBool::new(false));
    let mut handler =
        DemoHandler::with_analyser(RunSlicerHandler::new(req, Arc::clone(&recording_enabled)));
    handler.handle_header(&header);

    let mut packets = RawPacketStream::new(stream);
    while let Some(packet) = packets.next(&handler.state_handler)? {
        let is_message = matches!(packet, Packet::Message(_));
        let tick = u32::from(packet.tick()) as i32;
        if is_message {
            // Enable recording only on post-Signon/SyncTick `Packet::Message` packets.
            // Pre-sync Signon/DataTables/StringTables packets on long-uptime STV servers can
            // carry huge server uptime ticks (e.g. 968553) before SyncTick resets tick to 0!
            recording_enabled.store(true, Ordering::Relaxed);
            handler.handle_packet(packet)?;
            if tick > stop_after_tick {
                break;
            }
        } else {
            handler.handle_packet(packet)?;
        }
    }

    handler.into_output()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steam_id_normalization() {
        assert_eq!(normalize_steam_account_id("STEAM_0:0:123456"), Some(246912));
        assert_eq!(normalize_steam_account_id("STEAM_0:1:123456"), Some(246913));
        assert_eq!(normalize_steam_account_id("[U:1:246913]"), Some(246913));
        assert_eq!(
            normalize_steam_account_id("76561197960512641"),
            Some(246913)
        );
    }

    #[test]
    fn pitch_normalization_wraps_360() {
        assert!((normalize_pitch(271.0) - (-89.0)).abs() < 1e-4);
        assert!((normalize_pitch(350.0) - (-10.0)).abs() < 1e-4);
        assert!((normalize_pitch(45.0) - 45.0).abs() < 1e-4);
    }

    #[test]
    fn secondary_attack_pulse_marks_detonation_window() {
        // Simulated 20Hz STV snapshot ticks (~3 ticks apart)
        let ticks = vec![100, 103, 106, 109, 112, 115];
        let mut flags = vec![FLAG_ALIVE; ticks.len()];

        mark_flag_pulse_forward(&ticks, &mut flags, 105, 6, FLAG_SECONDARY_ATTACK);

        assert_eq!(flags[0] & FLAG_SECONDARY_ATTACK, 0);
        assert_eq!(flags[1] & FLAG_SECONDARY_ATTACK, 0);
        assert_ne!(flags[2] & FLAG_SECONDARY_ATTACK, 0); // tick 106 in [105..=111]
        assert_ne!(flags[3] & FLAG_SECONDARY_ATTACK, 0); // tick 109 in [105..=111]
        assert_eq!(flags[4] & FLAG_SECONDARY_ATTACK, 0); // tick 112 outside
        assert_eq!(flags[5] & FLAG_SECONDARY_ATTACK, 0);
    }

    #[test]
    fn sticky_launcher_charge_sets_weapon_kind_and_charge_time() {
        let mut wep = LiveWeapon {
            class_name: "CTFPipebombLauncher".to_string(),
            charge_begin_time: 12.5,
            ..Default::default()
        };
        assert_eq!(wep.weapon_kind_id(), WEAPON_STICKYBOMB);
        assert!(wep.charge_begin_time > 0.0);
        wep.charge_begin_time = 0.0;
        assert_eq!(wep.charge_begin_time, 0.0);
    }

    #[test]
    fn cow_mangler_and_loose_cannon_classification() {
        let cow_mangler = LiveWeapon {
            class_name: "CTFParticleCannon".to_string(),
            ..Default::default()
        };
        assert_eq!(cow_mangler.weapon_kind_id(), WEAPON_COW_MANGLER);
        assert_eq!(classify_projectile_class("CTFProjectile_EnergyBall"), PROJ_KIND_ROCKET);
        assert_eq!(classify_projectile_class("CTFProjectile_Rocket"), PROJ_KIND_ROCKET);

        let loose_cannon = LiveWeapon {
            class_name: "CTFCannon".to_string(),
            ..Default::default()
        };
        assert_eq!(loose_cannon.weapon_kind_id(), WEAPON_LOOSE_CANNON);
        assert_eq!(classify_projectile_class("CTFProjectile_Cannonball"), PROJ_KIND_PIPE);
    }

    #[test]
    fn item_def_index_jump_loadout_classification() {
        let cases: &[(i32, &str, u16)] = &[
            (127, "CTFRocketLauncher_DirectHit", WEAPON_DIRECT_HIT),
            (228, "CTFRocketLauncher", WEAPON_BLACK_BOX),
            (237, "CTFRocketLauncher", WEAPON_ROCKET_JUMPER),
            (414, "CTFRocketLauncher", WEAPON_LIBERTY_LAUNCHER),
            (441, "CTFParticleCannon", WEAPON_COW_MANGLER),
            (513, "CTFRocketLauncher", WEAPON_ORIGINAL),
            (730, "CTFRocketLauncher", WEAPON_BEGGARS_BAZOOKA),
            (1104, "CTFRocketLauncher_AirStrike", WEAPON_AIR_STRIKE),
            (10, "CTFShotgun_Soldier", WEAPON_SHOTGUN),
            (199, "CTFShotgun_Soldier", WEAPON_SHOTGUN),
            (415, "CTFShotgun_Soldier", WEAPON_RESERVE_SHOOTER),
            (1153, "CTFShotgun_Revenge", WEAPON_PANIC_ATTACK),
            (19, "CTFGrenadeLauncher", WEAPON_GRENADE_LAUNCHER),
            (308, "CTFGrenadeLauncher", WEAPON_LOCH_N_LOAD),
            (996, "CTFCannon", WEAPON_LOOSE_CANNON),
            (1151, "CTFGrenadeLauncher", WEAPON_IRON_BOMBER),
            (20, "CTFPipebombLauncher", WEAPON_STICKYBOMB),
            (130, "CTFPipebombLauncher", WEAPON_SCOTTISH_RESISTANCE),
            (265, "CTFPipebombLauncher", WEAPON_STICKY_JUMPER),
            (1150, "CTFPipebombLauncher", WEAPON_QUICKIEBOMB),
            (416, "CTFShovel", WEAPON_MARKET_GARDENER),
        ];
        for &(item_def, cls, expected) in cases {
            let wep = LiveWeapon {
                class_name: cls.to_string(),
                item_def_index: item_def,
                ..Default::default()
            };
            assert_eq!(wep.weapon_kind_id(), expected, "item_def={item_def} cls={cls}");
        }
        assert!(is_rocket_weapon_id(WEAPON_COW_MANGLER));
        assert!(is_rocket_weapon_id(WEAPON_ROCKET_JUMPER));
        assert!(is_rocket_weapon_id(WEAPON_BEGGARS_BAZOOKA));
        assert!(is_sticky_weapon_id(WEAPON_STICKY_JUMPER));
        assert!(is_grenade_weapon_id(WEAPON_IRON_BOMBER));
        assert!(is_non_projectile_weapon_id(WEAPON_SHOTGUN));
        assert!(is_non_projectile_weapon_id(WEAPON_RESERVE_SHOOTER));
        assert!(is_non_projectile_weapon_id(WEAPON_PANIC_ATTACK));
        assert!(is_non_projectile_weapon_id(WEAPON_MARKET_GARDENER));
    }
}
