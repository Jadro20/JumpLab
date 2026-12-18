use anyhow::{anyhow, ensure, Result};
use serde::{Deserialize, Serialize};
use std::io::{Cursor, Read};

pub const SYNCRUN_MAGIC: &[u8; 4] = b"SYNR";
pub const SYNCRUN_VERSION: u32 = 1;

pub const FLAG_ON_GROUND: u32 = 1 << 0;
pub const FLAG_DUCKING: u32 = 1 << 1;
pub const FLAG_IN_WATER: u32 = 1 << 2;
pub const FLAG_ATTACKING: u32 = 1 << 3;
pub const FLAG_SECONDARY_ATTACK: u32 = 1 << 4;
pub const FLAG_JUMPING: u32 = 1 << 5;
pub const FLAG_ALIVE: u32 = 1 << 6;

pub const PROJ_KIND_ROCKET: u32 = 1;
pub const PROJ_KIND_PIPE: u32 = 2;
pub const PROJ_KIND_STICKY: u32 = 3;
pub const PROJ_KIND_OTHER: u32 = 4;

pub const PROJ_FLAG_HAS_DETONATION: u32 = 1 << 0;

pub const WEAPON_UNKNOWN: u16 = 0;
pub const WEAPON_ROCKET_LAUNCHER: u16 = 1;
pub const WEAPON_ORIGINAL: u16 = 2;
pub const WEAPON_STICKYBOMB: u16 = 3;
pub const WEAPON_GRENADE_LAUNCHER: u16 = 4;
pub const WEAPON_SHOTGUN: u16 = 5;
pub const WEAPON_MELEE: u16 = 6;
// Extended jump loadout weapons (v1.4.0, backwards-compatible u16 IDs)
pub const WEAPON_ROCKET_JUMPER: u16 = 7;
pub const WEAPON_COW_MANGLER: u16 = 8;
pub const WEAPON_BEGGARS_BAZOOKA: u16 = 9;
pub const WEAPON_DIRECT_HIT: u16 = 10;
pub const WEAPON_BLACK_BOX: u16 = 11;
pub const WEAPON_LIBERTY_LAUNCHER: u16 = 12;
pub const WEAPON_AIR_STRIKE: u16 = 13;
pub const WEAPON_RESERVE_SHOOTER: u16 = 14;
pub const WEAPON_PANIC_ATTACK: u16 = 15;
pub const WEAPON_STICKY_JUMPER: u16 = 16;
pub const WEAPON_SCOTTISH_RESISTANCE: u16 = 17;
pub const WEAPON_QUICKIEBOMB: u16 = 18;
pub const WEAPON_IRON_BOMBER: u16 = 19;
pub const WEAPON_LOOSE_CANNON: u16 = 20;
pub const WEAPON_LOCH_N_LOAD: u16 = 21;
pub const WEAPON_MARKET_GARDENER: u16 = 22;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WearableInfo {
    pub model_path: String,
    pub item_def_index: i32,
    pub skin: i32,
    /// TF2 unusual particle effect ID (from `attach particle effect` attr 134/2041; 0 = none).
    #[serde(default)]
    pub unusual_effect: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunMetadata {
    pub run_id: String,
    pub source: String,
    pub record_id: Option<u64>,
    pub demo_id: Option<u64>,
    pub player_name: String,
    pub steam_id: String,
    pub player_class: String,
    pub map_name: String,
    pub zone_type: String,
    pub zone_index: u32,
    pub tick_rate: f32,
    pub start_tick: i32,
    pub end_tick: i32,
    pub run_start_tick: i32,
    pub run_end_tick: i32,
    pub duration_seconds: f64,
    pub is_pov_demo: bool,
    pub tick_count: u32,
    pub projectile_count: u32,
    #[serde(default)]
    pub body_mask: u32,
    #[serde(default)]
    pub cosmetics: Vec<WearableInfo>,
    #[serde(default)]
    pub cosmetics_extracted: bool,
    #[serde(default)]
    pub shots_extracted: bool,
    #[serde(default)]
    pub unusuals_extracted: bool,
}

#[derive(Debug, Clone)]
pub struct ProjectileSample {
    pub tick: i32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

#[derive(Debug, Clone)]
pub struct ProjectileTrack {
    pub entity_id: u32,
    pub kind: u32,
    pub spawn_tick: i32,
    pub end_tick: i32,
    pub detonation_pos: Option<[f32; 3]>,
    pub samples: Vec<ProjectileSample>,
}

#[derive(Debug, Clone)]
pub struct SyncRun {
    pub metadata: RunMetadata,
    pub ticks: Vec<i32>,
    pub origin_x: Vec<f32>,
    pub origin_y: Vec<f32>,
    pub origin_z: Vec<f32>,
    pub eye_pitch: Vec<f32>,
    pub eye_yaw: Vec<f32>,
    pub vel_x: Vec<f32>,
    pub vel_y: Vec<f32>,
    pub vel_z: Vec<f32>,
    pub view_offset_z: Vec<f32>,
    pub flags: Vec<u32>,
    pub health: Vec<u16>,
    pub ammo_clip: Vec<u16>,
    pub active_weapon_id: Vec<u16>,
    pub projectiles: Vec<ProjectileTrack>,
}

fn pad4(len: usize) -> usize {
    (4 - (len % 4)) % 4
}

pub fn encode_syncrun(run: &SyncRun) -> Result<Vec<u8>> {
    let tick_count = run.ticks.len();
    ensure!(run.origin_x.len() == tick_count, "origin_x len mismatch");
    ensure!(run.origin_y.len() == tick_count, "origin_y len mismatch");
    ensure!(run.origin_z.len() == tick_count, "origin_z len mismatch");
    ensure!(run.eye_pitch.len() == tick_count, "eye_pitch len mismatch");
    ensure!(run.eye_yaw.len() == tick_count, "eye_yaw len mismatch");
    ensure!(run.vel_x.len() == tick_count, "vel_x len mismatch");
    ensure!(run.vel_y.len() == tick_count, "vel_y len mismatch");
    ensure!(run.vel_z.len() == tick_count, "vel_z len mismatch");
    ensure!(run.view_offset_z.len() == tick_count, "view_offset_z len mismatch");
    ensure!(run.flags.len() == tick_count, "flags len mismatch");
    ensure!(run.health.len() == tick_count, "health len mismatch");
    ensure!(run.ammo_clip.len() == tick_count, "ammo_clip len mismatch");
    ensure!(run.active_weapon_id.len() == tick_count, "active_weapon_id len mismatch");

    let mut meta = run.metadata.clone();
    meta.tick_count = tick_count as u32;
    meta.projectile_count = run.projectiles.len() as u32;
    let json_bytes = serde_json::to_vec(&meta)?;
    let json_pad = pad4(json_bytes.len());

    let proj_count = run.projectiles.len();
    let total_proj_samples: usize = run.projectiles.iter().map(|p| p.samples.len()).sum();

    let u16_pad = pad4(tick_count * 2);
    let est_size = 32
        + json_bytes.len()
        + json_pad
        + tick_count * (11 * 4 + 3 * 2)
        + u16_pad * 3
        + proj_count * 40
        + total_proj_samples * 16;

    let mut out = Vec::with_capacity(est_size);

    // 32-byte header
    out.extend_from_slice(SYNCRUN_MAGIC);
    out.extend_from_slice(&SYNCRUN_VERSION.to_le_bytes());
    out.extend_from_slice(&(json_bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(&(tick_count as u32).to_le_bytes());
    out.extend_from_slice(&(proj_count as u32).to_le_bytes());
    out.extend_from_slice(&(total_proj_samples as u32).to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());

    // Metadata JSON (4-byte aligned)
    out.extend_from_slice(&json_bytes);
    out.resize(out.len() + json_pad, 0);

    // Player track SoA (all 4-byte aligned)
    for &v in &run.ticks {
        out.extend_from_slice(&v.to_le_bytes());
    }
    for slice in [
        &run.origin_x,
        &run.origin_y,
        &run.origin_z,
        &run.eye_pitch,
        &run.eye_yaw,
        &run.vel_x,
        &run.vel_y,
        &run.vel_z,
        &run.view_offset_z,
    ] {
        for &v in slice {
            out.extend_from_slice(&v.to_le_bytes());
        }
    }
    for &v in &run.flags {
        out.extend_from_slice(&v.to_le_bytes());
    }
    for slice in [&run.health, &run.ammo_clip, &run.active_weapon_id] {
        for &v in slice {
            out.extend_from_slice(&v.to_le_bytes());
        }
        out.resize(out.len() + u16_pad, 0);
    }

    // Projectile header table (40 bytes each)
    let mut sample_offset: u32 = 0;
    for proj in &run.projectiles {
        let count = proj.samples.len() as u32;
        let (det, pflags) = match proj.detonation_pos {
            Some(pos) => (pos, PROJ_FLAG_HAS_DETONATION),
            None => ([0.0, 0.0, 0.0], 0),
        };
        out.extend_from_slice(&proj.entity_id.to_le_bytes());
        out.extend_from_slice(&proj.kind.to_le_bytes());
        out.extend_from_slice(&proj.spawn_tick.to_le_bytes());
        out.extend_from_slice(&proj.end_tick.to_le_bytes());
        out.extend_from_slice(&sample_offset.to_le_bytes());
        out.extend_from_slice(&count.to_le_bytes());
        out.extend_from_slice(&det[0].to_le_bytes());
        out.extend_from_slice(&det[1].to_le_bytes());
        out.extend_from_slice(&det[2].to_le_bytes());
        out.extend_from_slice(&pflags.to_le_bytes());
        sample_offset += count;
    }

    // Projectile sample table (16 bytes each)
    for proj in &run.projectiles {
        for s in &proj.samples {
            out.extend_from_slice(&s.tick.to_le_bytes());
            out.extend_from_slice(&s.x.to_le_bytes());
            out.extend_from_slice(&s.y.to_le_bytes());
            out.extend_from_slice(&s.z.to_le_bytes());
        }
    }

    Ok(out)
}

pub fn read_syncrun_metadata(bytes: &[u8]) -> Result<RunMetadata> {
    ensure!(bytes.len() >= 32, "syncrun file too short");
    ensure!(&bytes[0..4] == SYNCRUN_MAGIC, "invalid syncrun magic");
    let version = u32::from_le_bytes(bytes[4..8].try_into()?);
    ensure!(version == SYNCRUN_VERSION, "unsupported syncrun version {version}");
    let json_len = u32::from_le_bytes(bytes[8..12].try_into()?) as usize;
    ensure!(bytes.len() >= 32 + json_len, "syncrun metadata truncated");
    let meta: RunMetadata = serde_json::from_slice(&bytes[32..32 + json_len])?;
    Ok(meta)
}

pub fn decode_syncrun(bytes: &[u8]) -> Result<SyncRun> {
    let metadata = read_syncrun_metadata(bytes)?;
    let mut cur = Cursor::new(bytes);
    cur.set_position(8);

    let json_len = read_u32(&mut cur)? as usize;
    let tick_count = read_u32(&mut cur)? as usize;
    let proj_count = read_u32(&mut cur)? as usize;
    let total_proj_samples = read_u32(&mut cur)? as usize;
    let _r0 = read_u32(&mut cur)?;
    let _r1 = read_u32(&mut cur)?;

    cur.set_position((32 + json_len + pad4(json_len)) as u64);

    let ticks = read_i32_vec(&mut cur, tick_count)?;
    let origin_x = read_f32_vec(&mut cur, tick_count)?;
    let origin_y = read_f32_vec(&mut cur, tick_count)?;
    let origin_z = read_f32_vec(&mut cur, tick_count)?;
    let eye_pitch = read_f32_vec(&mut cur, tick_count)?;
    let eye_yaw = read_f32_vec(&mut cur, tick_count)?;
    let vel_x = read_f32_vec(&mut cur, tick_count)?;
    let vel_y = read_f32_vec(&mut cur, tick_count)?;
    let vel_z = read_f32_vec(&mut cur, tick_count)?;
    let view_offset_z = read_f32_vec(&mut cur, tick_count)?;
    let flags = read_u32_vec(&mut cur, tick_count)?;

    let u16_pad = pad4(tick_count * 2) as u64;
    let health = read_u16_vec(&mut cur, tick_count)?;
    cur.set_position(cur.position() + u16_pad);
    let ammo_clip = read_u16_vec(&mut cur, tick_count)?;
    cur.set_position(cur.position() + u16_pad);
    let active_weapon_id = read_u16_vec(&mut cur, tick_count)?;
    cur.set_position(cur.position() + u16_pad);

    struct ProjHeader {
        entity_id: u32,
        kind: u32,
        spawn_tick: i32,
        end_tick: i32,
        sample_offset: u32,
        sample_count: u32,
        det: [f32; 3],
        flags: u32,
    }
    let mut headers = Vec::with_capacity(proj_count);
    for _ in 0..proj_count {
        headers.push(ProjHeader {
            entity_id: read_u32(&mut cur)?,
            kind: read_u32(&mut cur)?,
            spawn_tick: read_i32(&mut cur)?,
            end_tick: read_i32(&mut cur)?,
            sample_offset: read_u32(&mut cur)?,
            sample_count: read_u32(&mut cur)?,
            det: [read_f32(&mut cur)?, read_f32(&mut cur)?, read_f32(&mut cur)?],
            flags: read_u32(&mut cur)?,
        });
    }

    let mut all_samples = Vec::with_capacity(total_proj_samples);
    for _ in 0..total_proj_samples {
        all_samples.push(ProjectileSample {
            tick: read_i32(&mut cur)?,
            x: read_f32(&mut cur)?,
            y: read_f32(&mut cur)?,
            z: read_f32(&mut cur)?,
        });
    }

    let mut projectiles = Vec::with_capacity(proj_count);
    for h in headers {
        let start = h.sample_offset as usize;
        let end = start + h.sample_count as usize;
        if end > all_samples.len() {
            return Err(anyhow!("projectile sample slice out of bounds"));
        }
        projectiles.push(ProjectileTrack {
            entity_id: h.entity_id,
            kind: h.kind,
            spawn_tick: h.spawn_tick,
            end_tick: h.end_tick,
            detonation_pos: if (h.flags & PROJ_FLAG_HAS_DETONATION) != 0 {
                Some(h.det)
            } else {
                None
            },
            samples: all_samples[start..end].to_vec(),
        });
    }

    Ok(SyncRun {
        metadata,
        ticks,
        origin_x,
        origin_y,
        origin_z,
        eye_pitch,
        eye_yaw,
        vel_x,
        vel_y,
        vel_z,
        view_offset_z,
        flags,
        health,
        ammo_clip,
        active_weapon_id,
        projectiles,
    })
}

fn read_u32(cur: &mut Cursor<&[u8]>) -> Result<u32> {
    let mut b = [0u8; 4];
    cur.read_exact(&mut b)?;
    Ok(u32::from_le_bytes(b))
}

fn read_i32(cur: &mut Cursor<&[u8]>) -> Result<i32> {
    let mut b = [0u8; 4];
    cur.read_exact(&mut b)?;
    Ok(i32::from_le_bytes(b))
}

fn read_f32(cur: &mut Cursor<&[u8]>) -> Result<f32> {
    let mut b = [0u8; 4];
    cur.read_exact(&mut b)?;
    Ok(f32::from_le_bytes(b))
}

fn read_u16(cur: &mut Cursor<&[u8]>) -> Result<u16> {
    let mut b = [0u8; 2];
    cur.read_exact(&mut b)?;
    Ok(u16::from_le_bytes(b))
}

fn read_i32_vec(cur: &mut Cursor<&[u8]>, n: usize) -> Result<Vec<i32>> {
    let mut v = Vec::with_capacity(n);
    for _ in 0..n {
        v.push(read_i32(cur)?);
    }
    Ok(v)
}

fn read_u32_vec(cur: &mut Cursor<&[u8]>, n: usize) -> Result<Vec<u32>> {
    let mut v = Vec::with_capacity(n);
    for _ in 0..n {
        v.push(read_u32(cur)?);
    }
    Ok(v)
}

fn read_f32_vec(cur: &mut Cursor<&[u8]>, n: usize) -> Result<Vec<f32>> {
    let mut v = Vec::with_capacity(n);
    for _ in 0..n {
        v.push(read_f32(cur)?);
    }
    Ok(v)
}

fn read_u16_vec(cur: &mut Cursor<&[u8]>, n: usize) -> Result<Vec<u16>> {
    let mut v = Vec::with_capacity(n);
    for _ in 0..n {
        v.push(read_u16(cur)?);
    }
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_syncrun_binary() {
        let run = SyncRun {
            metadata: RunMetadata {
                run_id: "test-1".into(),
                source: "local".into(),
                record_id: Some(8758401),
                demo_id: Some(123),
                player_name: "Jumper".into(),
                steam_id: "STEAM_0:1:12345".into(),
                player_class: "soldier".into(),
                map_name: "jump_beef".into(),
                zone_type: "map".into(),
                zone_index: 1,
                tick_rate: 66.666664,
                start_tick: 100,
                end_tick: 102,
                run_start_tick: 100,
                run_end_tick: 102,
                duration_seconds: 0.03,
                is_pov_demo: false,
                tick_count: 3,
                projectile_count: 1,
                body_mask: 2,
                cosmetics: vec![WearableInfo {
                    model_path: "models/player/items/soldier/soldier_officer.mdl".into(),
                    item_def_index: 378,
                    skin: 0,
                    unusual_effect: 13,
                }],
                cosmetics_extracted: true,
                shots_extracted: true,
                unusuals_extracted: true,
            },
            ticks: vec![100, 101, 102],
            origin_x: vec![0.0, 10.0, 20.0],
            origin_y: vec![1.0, 2.0, 3.0],
            origin_z: vec![64.0, 70.0, 72.0],
            eye_pitch: vec![45.0, 30.0, 0.0],
            eye_yaw: vec![90.0, 92.0, 95.0],
            vel_x: vec![300.0, 400.0, 500.0],
            vel_y: vec![0.0, 50.0, 100.0],
            vel_z: vec![200.0, 180.0, 160.0],
            view_offset_z: vec![68.0, 45.0, 45.0],
            flags: vec![FLAG_ALIVE | FLAG_ON_GROUND, FLAG_ALIVE | FLAG_DUCKING, FLAG_ALIVE],
            health: vec![200, 180, 180],
            ammo_clip: vec![4, 3, 3],
            active_weapon_id: vec![WEAPON_ORIGINAL, WEAPON_ORIGINAL, WEAPON_ORIGINAL],
            projectiles: vec![ProjectileTrack {
                entity_id: 42,
                kind: PROJ_KIND_ROCKET,
                spawn_tick: 100,
                end_tick: 102,
                detonation_pos: Some([12.0, 2.0, 32.0]),
                samples: vec![
                    ProjectileSample { tick: 100, x: 0.0, y: 1.0, z: 60.0 },
                    ProjectileSample { tick: 101, x: 6.0, y: 1.5, z: 46.0 },
                    ProjectileSample { tick: 102, x: 12.0, y: 2.0, z: 32.0 },
                ],
            }],
        };

        let bytes = encode_syncrun(&run).unwrap();
        let decoded = decode_syncrun(&bytes).unwrap();
        assert_eq!(decoded.metadata.run_id, "test-1");
        assert_eq!(decoded.ticks, vec![100, 101, 102]);
        assert_eq!(decoded.active_weapon_id, vec![WEAPON_ORIGINAL; 3]);
        assert_eq!(decoded.projectiles.len(), 1);
        assert_eq!(decoded.projectiles[0].detonation_pos, Some([12.0, 2.0, 32.0]));
    }

    #[test]
    fn roundtrip_secondary_attack_and_sticky_flags() {
        let run = SyncRun {
            metadata: RunMetadata {
                run_id: "demo-sticky-test".into(),
                source: "local".into(),
                record_id: None,
                demo_id: None,
                player_name: "DemoJumper".into(),
                steam_id: "STEAM_0:0:999".into(),
                player_class: "demoman".into(),
                map_name: "jump_demo".into(),
                zone_type: "map".into(),
                zone_index: 1,
                tick_rate: 66.666664,
                start_tick: 200,
                end_tick: 206,
                run_start_tick: 200,
                run_end_tick: 206,
                duration_seconds: 0.09,
                is_pov_demo: false,
                tick_count: 3,
                projectile_count: 1,
                body_mask: 0,
                cosmetics: Vec::new(),
                cosmetics_extracted: true,
                shots_extracted: true,
                unusuals_extracted: true,
            },
            ticks: vec![200, 203, 206],
            origin_x: vec![0.0, 20.0, 40.0],
            origin_y: vec![0.0, 0.0, 0.0],
            origin_z: vec![64.0, 80.0, 120.0],
            eye_pitch: vec![40.0, 30.0, 10.0],
            eye_yaw: vec![0.0, 5.0, 10.0],
            vel_x: vec![200.0, 400.0, 600.0],
            vel_y: vec![0.0, 10.0, 20.0],
            vel_z: vec![0.0, 300.0, 260.0],
            view_offset_z: vec![68.0, 45.0, 45.0],
            flags: vec![
                FLAG_ALIVE | FLAG_ON_GROUND | FLAG_ATTACKING,
                FLAG_ALIVE | FLAG_DUCKING | FLAG_SECONDARY_ATTACK,
                FLAG_ALIVE | FLAG_SECONDARY_ATTACK,
            ],
            health: vec![175, 175, 175],
            ammo_clip: vec![8, 7, 7],
            active_weapon_id: vec![WEAPON_STICKYBOMB; 3],
            projectiles: vec![ProjectileTrack {
                entity_id: 99,
                kind: PROJ_KIND_STICKY,
                spawn_tick: 200,
                end_tick: 203,
                detonation_pos: Some([10.0, 0.0, 64.0]),
                samples: vec![
                    ProjectileSample { tick: 200, x: 0.0, y: 0.0, z: 64.0 },
                    ProjectileSample { tick: 203, x: 10.0, y: 0.0, z: 64.0 },
                ],
            }],
        };

        let bytes = encode_syncrun(&run).unwrap();
        let decoded = decode_syncrun(&bytes).unwrap();
        assert_eq!(decoded.flags[0] & FLAG_ATTACKING, FLAG_ATTACKING);
        assert_eq!(decoded.flags[0] & FLAG_SECONDARY_ATTACK, 0);
        assert_eq!(decoded.flags[1] & FLAG_SECONDARY_ATTACK, FLAG_SECONDARY_ATTACK);
        assert_eq!(decoded.flags[2] & FLAG_SECONDARY_ATTACK, FLAG_SECONDARY_ATTACK);
        assert_eq!(decoded.projectiles[0].kind, PROJ_KIND_STICKY);
        assert_eq!(decoded.projectiles[0].detonation_pos, Some([10.0, 0.0, 64.0]));
    }
}
