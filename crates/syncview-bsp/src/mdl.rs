//! Pure-Rust Source Engine StudioModel (`.mdl` + `.vvd` + `.dx90.vtx`) static prop parser.
//! Extracts LOD 0 geometry, normals, UVs, and per-mesh material paths (supporting skin families).

use crate::vmt::{decode_vtf_to_rgba, normalize_material_name, AssetResolver};
use crate::vpk::VpkCollection;
use anyhow::{anyhow, Context, Result};
use image::RgbaImage;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::f32::consts::PI;
use std::fs;
use std::path::{Path, PathBuf};

pub const STANDALONE_MODEL_MAGIC: &[u8; 4] = b"SYNP";
pub const STANDALONE_ANIM_MAGIC: &[u8; 4] = b"SYNA";
pub const STANDALONE_MODEL_VERSION: u32 = 3;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StandaloneModelMaterial {
    pub id: u32,
    pub name: String,
    pub texture_url: Option<String>,
    pub fallback_color: [u8; 3],
    #[serde(default)]
    pub no_cull: bool,
    #[serde(default)]
    pub alpha_test: bool,
    #[serde(default)]
    pub alpha_test_reference: f32,
    #[serde(default)]
    pub translucent: bool,
    #[serde(default)]
    pub additive: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StandaloneMeshGroup {
    pub material_id: u32,
    #[serde(default)]
    pub bodypart_name: String,
    pub index_offset: u32,
    pub index_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StandaloneBoneInfo {
    pub name: String,
    pub parent: i32,
    pub pos: [f32; 3],
    pub quat: [f32; 4],
    /// Row-major 3x4 Source `poseToBone` inverse-bind matrix.
    pub pose_to_bone: [f32; 12],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StandaloneAnimClip {
    pub name: String,
    pub fps: f32,
    pub frame_count: u32,
    /// Offset in floats (not bytes) into `animations.bin` float payload.
    pub float_offset: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StandaloneModelManifest {
    pub version: u32,
    pub key: String,
    pub bounds_min: [f32; 3],
    pub bounds_max: [f32; 3],
    pub vertex_count: u32,
    pub index_count: u32,
    pub materials: Vec<StandaloneModelMaterial>,
    pub mesh_groups: Vec<StandaloneMeshGroup>,
    #[serde(default)]
    pub bones: Vec<StandaloneBoneInfo>,
    #[serde(default)]
    pub animations: Vec<StandaloneAnimClip>,
    #[serde(default)]
    pub animations_url: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ParsedMdlBone {
    pub name: String,
    pub parent: i32,
    pub pos: [f32; 3],
    pub quat: [f32; 4],
    pub rot: [f32; 3],
    pub pos_scale: [f32; 3],
    pub rot_scale: [f32; 3],
    pub pose_to_bone: [f32; 12],
}

#[derive(Debug, Clone)]
pub struct PropSubMesh {
    /// Material path relative to `materials/` (e.g. `models/props_2fort/crate01`).
    pub material_index: usize,
    pub bodypart_name: String,
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub uvs: Vec<[f32; 2]>,
    pub bone_indices: Vec<[u8; 4]>,
    pub bone_weights: Vec<[f32; 4]>,
    pub indices: Vec<u32>,
}

#[derive(Debug, Clone)]
pub struct ParsedStaticModel {
    pub materials: Vec<String>,
    pub skin_table: Vec<Vec<usize>>,
    pub bones: Vec<ParsedMdlBone>,
    pub meshes: Vec<PropSubMesh>,
}

impl ParsedStaticModel {
    pub fn material_for_skin(&self, material_index: usize, skin: i32) -> &str {
        if let Some(family) = self.skin_table.get(skin.max(0) as usize) {
            if let Some(&mapped) = family.get(material_index) {
                if let Some(name) = self.materials.get(mapped) {
                    return name.as_str();
                }
            }
        }
        self.materials
            .get(material_index)
            .map(|s| s.as_str())
            .unwrap_or("dev/dev_measuregeneric01")
    }
}

#[derive(Clone, Copy)]
struct VvdVertex {
    pos: [f32; 3],
    norm: [f32; 3],
    uv: [f32; 2],
    bone_indices: [u8; 4],
    bone_weights: [f32; 4],
}

#[inline]
fn ri16(b: &[u8], off: usize) -> Option<i16> {
    Some(i16::from_le_bytes(b.get(off..off + 2)?.try_into().ok()?))
}

#[inline]
fn ru64(b: &[u8], off: usize) -> Option<u64> {
    Some(u64::from_le_bytes(b.get(off..off + 8)?.try_into().ok()?))
}

#[inline]
fn ri32(b: &[u8], off: usize) -> Option<i32> {
    Some(i32::from_le_bytes(b.get(off..off + 4)?.try_into().ok()?))
}

#[inline]
fn ru16(b: &[u8], off: usize) -> Option<u16> {
    Some(u16::from_le_bytes(b.get(off..off + 2)?.try_into().ok()?))
}

#[inline]
fn rf32(b: &[u8], off: usize) -> Option<f32> {
    Some(f32::from_le_bytes(b.get(off..off + 4)?.try_into().ok()?))
}

fn read_cstr(b: &[u8], off: usize) -> Option<String> {
    if off >= b.len() {
        return None;
    }
    let slice = &b[off..];
    let end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
    Some(String::from_utf8_lossy(&slice[..end]).into_owned())
}

/// Loads and parses a Source static prop model (`models/.../foo.mdl`) from BSP pakfile,
/// loose TF2 directories, or Steam VPK archives.
pub fn load_static_model(resolver: &AssetResolver<'_>, model_path: &str) -> Option<ParsedStaticModel> {
    let clean = model_path
        .trim()
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_ascii_lowercase();
    let stem = clean.strip_suffix(".mdl").unwrap_or(&clean);

    let mdl_bytes = resolver.read_asset(&format!("{stem}.mdl"))?;
    let vvd_bytes = resolver.read_asset(&format!("{stem}.vvd"))?;
    let vtx_bytes = resolver
        .read_asset(&format!("{stem}.dx90.vtx"))
        .or_else(|| resolver.read_asset(&format!("{stem}.dx80.vtx")))
        .or_else(|| resolver.read_asset(&format!("{stem}.sw.vtx")))?;

    parse_studio_model(resolver, &mdl_bytes, &vvd_bytes, &vtx_bytes)
}

fn parse_studio_model(
    resolver: &AssetResolver<'_>,
    mdl: &[u8],
    vvd: &[u8],
    vtx: &[u8],
) -> Option<ParsedStaticModel> {
    // --- 1. Parse MDL header (IDST v44..v49) ---
    if mdl.len() < 260 || &mdl[0..4] != b"IDST" {
        return None;
    }
    let version = ri32(mdl, 4)?;
    if !(44..=49).contains(&version) {
        return None;
    }

    // Offsets in studiohdr_t (standard Source v44-v49):
    // 204: numtextures, 208: textureindex
    // 212: numcdtextures, 216: cdtextureindex
    // 220: numskinref, 224: numskinfamilies, 228: skinindex
    // 232: numbodyparts, 236: bodypartindex
    let num_textures = ri32(mdl, 204)?.max(0).min(1024) as usize;
    let texture_index = ri32(mdl, 208)?.max(0) as usize;
    let num_cd_textures = ri32(mdl, 212)?.max(0).min(128) as usize;
    let cd_texture_index = ri32(mdl, 216)?.max(0) as usize;
    let num_skin_ref = ri32(mdl, 220)?.max(0).min(1024) as usize;
    let num_skin_families = ri32(mdl, 224)?.max(0).min(256) as usize;
    let skin_index = ri32(mdl, 228)?.max(0) as usize;
    let num_bodyparts = ri32(mdl, 232)?.max(0).min(128) as usize;
    let bodypart_index = ri32(mdl, 236)?.max(0) as usize;

    // Collect texture search directories (cdtextures)
    let mut cd_dirs: Vec<String> = Vec::with_capacity(num_cd_textures);
    for i in 0..num_cd_textures {
        let off = ri32(mdl, cd_texture_index + i * 4)? as usize;
        if let Some(dir) = read_cstr(mdl, off) {
            let norm = dir
                .replace('\\', "/")
                .trim_matches('/')
                .to_ascii_lowercase();
            cd_dirs.push(norm);
        }
    }
    let primary_dir = cd_dirs.first().cloned().unwrap_or_default();

    // Collect texture names (mstudiotexture_t is 64 bytes; sznameindex at +0)
    // Try each cd_dir against AssetResolver so multi-cdmaterials models find their real VMT!
    let mut materials: Vec<String> = Vec::with_capacity(num_textures);
    for i in 0..num_textures {
        let entry_off = texture_index + i * 64;
        let name_rel = ri32(mdl, entry_off)?;
        let name_pos = (entry_off as isize).checked_add(name_rel as isize)?;
        let raw_name = if name_pos >= 0 {
            read_cstr(mdl, name_pos as usize)
        } else {
            None
        }
        .unwrap_or_default()
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_ascii_lowercase();

        let resolved = if raw_name.contains('/') {
            raw_name
        } else {
            let mut found = None;
            for dir in &cd_dirs {
                let cand = if dir.is_empty() {
                    raw_name.clone()
                } else {
                    format!("{dir}/{raw_name}")
                };
                if resolver.has_material(&cand) {
                    found = Some(cand);
                    break;
                }
            }
            found.unwrap_or_else(|| {
                if primary_dir.is_empty() {
                    raw_name
                } else {
                    format!("{primary_dir}/{raw_name}")
                }
            })
        };
        materials.push(resolved);
    }

    // Read skin family lookup table (num_skin_families x num_skin_ref u16s)
    let mut skin_table: Vec<Vec<usize>> = Vec::with_capacity(num_skin_families);
    if num_skin_ref > 0 && num_skin_families > 0 && skin_index > 0 {
        for f in 0..num_skin_families {
            let mut row = Vec::with_capacity(num_skin_ref);
            for r in 0..num_skin_ref {
                let idx = ru16(mdl, skin_index + (f * num_skin_ref + r) * 2).unwrap_or(0) as usize;
                row.push(idx);
            }
            skin_table.push(row);
        }
    }

    // Parse MDL bone hierarchy (mstudiobone_t = 216 bytes)
    let bones = parse_mdl_bones(mdl);

    // --- 2. Parse VVD vertices (IDSV v4) ---
    let vvd_verts = parse_vvd_lod0(vvd)?;
    if vvd_verts.is_empty() {
        return None;
    }

    // --- 3. Parse VTX (v7) + MDL bodyparts/models/meshes ---
    // VTX FileHeader_t (36 bytes, packed):
    //  0: version (i32 = 7)
    //  4: vertCacheSize (i32)
    //  8: maxBonesPerStrip (u16), 10: maxBonesPerTri (u16)
    // 12: maxBonesPerVert (i32), 16: checkSum (i32)
    // 20: numLODs (i32), 24: materialReplacementListOffset (i32)
    // 28: numBodyParts (i32), 32: bodyPartOffset (i32)
    if vtx.len() < 36 || ri32(vtx, 0)? != 7 {
        return None;
    }
    let vtx_num_bp = ri32(vtx, 28)?.max(0).min(128) as usize;
    let vtx_bp_off = ri32(vtx, 32)?.max(0) as usize;
    let bp_count = num_bodyparts.min(vtx_num_bp);

    let mut out_meshes: Vec<PropSubMesh> = Vec::new();

    for bp_idx in 0..bp_count {
        // MDL mstudiobodyparts_t (16 bytes): +0 sznameindex, +4 nummodels, +12 modelindex
        let mdl_bp_off = bodypart_index + bp_idx * 16;
        let bp_name_rel = ri32(mdl, mdl_bp_off).unwrap_or(0);
        let bodypart_name = usize::try_from(mdl_bp_off as isize + bp_name_rel as isize)
            .ok()
            .and_then(|pos| read_cstr(mdl, pos))
            .unwrap_or_default()
            .to_ascii_lowercase();
        let mdl_num_models = ri32(mdl, mdl_bp_off + 4)?.max(0) as usize;
        let mdl_model_rel = ri32(mdl, mdl_bp_off + 12)?;
        if mdl_num_models == 0 {
            continue;
        }
        let mdl_model_off = usize::try_from(mdl_bp_off as isize + mdl_model_rel as isize).ok()?;

        // VTX BodyPartHeader_t (8 bytes): +0 numModels, +4 modelOffset
        let vtx_cur_bp = vtx_bp_off + bp_idx * 8;
        let vtx_num_models = ri32(vtx, vtx_cur_bp)?.max(0) as usize;
        let vtx_model_rel = ri32(vtx, vtx_cur_bp + 4)?;
        if vtx_num_models == 0 {
            continue;
        }
        let vtx_model_off = usize::try_from(vtx_cur_bp as isize + vtx_model_rel as isize).ok()?;

        // For static props, model 0 of each bodypart is the active default model
        // MDL mstudiomodel_t (148 bytes):
        // +72 nummeshes (i32), +76 meshindex (i32)
        // +80 numvertices (i32), +84 vertexindex (i32 byte offset into VVD = vertex_offset * 48)
        let mdl_num_meshes = ri32(mdl, mdl_model_off + 72)?.max(0).min(512) as usize;
        let mdl_mesh_rel = ri32(mdl, mdl_model_off + 76)?;
        let mdl_vert_byte_off = ri32(mdl, mdl_model_off + 84)?.max(0) as usize;
        let model_vert_base = mdl_vert_byte_off / 48;
        let mdl_meshes_base = usize::try_from(mdl_model_off as isize + mdl_mesh_rel as isize).ok()?;

        // VTX ModelHeader_t (8 bytes): +0 numLODs, +4 lodOffset
        let vtx_num_lods = ri32(vtx, vtx_model_off)?.max(0) as usize;
        let vtx_lod_rel = ri32(vtx, vtx_model_off + 4)?;
        if vtx_num_lods == 0 {
            continue;
        }
        // LOD 0: ModelLODHeader_t (12 bytes): +0 numMeshes, +4 meshOffset
        let vtx_lod0_off = usize::try_from(vtx_model_off as isize + vtx_lod_rel as isize).ok()?;
        let vtx_num_meshes = ri32(vtx, vtx_lod0_off)?.max(0).min(512) as usize;
        let vtx_mesh_rel = ri32(vtx, vtx_lod0_off + 4)?;
        let vtx_meshes_base = usize::try_from(vtx_lod0_off as isize + vtx_mesh_rel as isize).ok()?;

        let mesh_count = mdl_num_meshes.min(vtx_num_meshes);

        for m_idx in 0..mesh_count {
            // MDL mstudiomesh_t (116 bytes): +0 material (i32), +4 modelindex, +8 numvertices, +12 vertexoffset
            let mdl_m_off = mdl_meshes_base + m_idx * 116;
            let mat_idx = ri32(mdl, mdl_m_off)?.max(0) as usize;
            let mesh_vert_off = ri32(mdl, mdl_m_off + 12)?.max(0) as usize;

            // VTX MeshHeader_t (9 bytes, packed): +0 numStripGroups (i32), +4 stripGroupHeaderOffset (i32), +8 flags (u8)
            let vtx_m_off = vtx_meshes_base + m_idx * 9;
            let num_sgs = ri32(vtx, vtx_m_off)?.max(0).min(256) as usize;
            let sg_rel = ri32(vtx, vtx_m_off + 4)?;
            let Ok(sg_base) = usize::try_from(vtx_m_off as isize + sg_rel as isize) else {
                continue;
            };

            let mut positions = Vec::new();
            let mut normals = Vec::new();
            let mut uvs = Vec::new();
            let mut bone_indices = Vec::new();
            let mut bone_weights = Vec::new();
            let mut indices = Vec::new();

            // StripGroupHeader_t (25 bytes packed in Source v44-v48 / TF2):
            // +0 numVerts, +4 vertOffset, +8 numIndices, +12 indexOffset, +16 numStrips, +20 stripOffset, +24 flags
            let sg_stride = 25usize;

            for sg_idx in 0..num_sgs {
                let sg_off = sg_base + sg_idx * sg_stride;
                if sg_off + 25 > vtx.len() {
                    break;
                }
                let num_verts = ri32(vtx, sg_off)?.max(0) as usize;
                let vert_rel = ri32(vtx, sg_off + 4)?;
                let num_indices = ri32(vtx, sg_off + 8)?.max(0) as usize;
                let idx_rel = ri32(vtx, sg_off + 12)?;
                let num_strips = ri32(vtx, sg_off + 16)?.max(0).min(1024) as usize;
                let strip_rel = ri32(vtx, sg_off + 20)?;

                if num_verts == 0 || num_indices < 3 || num_verts > 200_000 || num_indices > 600_000 {
                    continue;
                }

                let Ok(verts_off) = usize::try_from(sg_off as isize + vert_rel as isize) else {
                    continue;
                };
                let Ok(indices_off) = usize::try_from(sg_off as isize + idx_rel as isize) else {
                    continue;
                };
                if verts_off + num_verts * 9 > vtx.len() || indices_off + num_indices * 2 > vtx.len() {
                    continue;
                }

                let base_out_vert = positions.len() as u32;
                let mut valid_group = true;

                for vi in 0..num_verts {
                    // VTX Vertex_t (9 bytes): +4 origMeshVertID (u16)
                    let orig_id = ru16(vtx, verts_off + vi * 9 + 4)? as usize;
                    let global_vi = model_vert_base + mesh_vert_off + orig_id;
                    let Some(v) = vvd_verts.get(global_vi) else {
                        valid_group = false;
                        break;
                    };
                    positions.push(v.pos);
                    normals.push(v.norm);
                    uvs.push(v.uv);
                    bone_indices.push(v.bone_indices);
                    bone_weights.push(v.bone_weights);
                }
                if !valid_group {
                    positions.truncate(base_out_vert as usize);
                    normals.truncate(base_out_vert as usize);
                    uvs.truncate(base_out_vert as usize);
                    bone_indices.truncate(base_out_vert as usize);
                    bone_weights.truncate(base_out_vert as usize);
                    continue;
                }

                // Helper to push a triangle with guaranteed outward CCW winding matching vertex normals
                let push_oriented_tri = |indices: &mut Vec<u32>, a: u32, b: u32, c: u32| {
                    if (a as usize) >= num_verts
                        || (b as usize) >= num_verts
                        || (c as usize) >= num_verts
                        || a == b
                        || b == c
                        || a == c
                    {
                        return;
                    }
                    let ia = (base_out_vert + a) as usize;
                    let ib = (base_out_vert + b) as usize;
                    let ic = (base_out_vert + c) as usize;
                    let p0 = positions[ia];
                    let p1 = positions[ib];
                    let p2 = positions[ic];
                    let e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
                    let e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
                    let cx = e1[1] * e2[2] - e1[2] * e2[1];
                    let cy = e1[2] * e2[0] - e1[0] * e2[2];
                    let cz = e1[0] * e2[1] - e1[1] * e2[0];
                    let nx = normals[ia][0] + normals[ib][0] + normals[ic][0];
                    let ny = normals[ia][1] + normals[ib][1] + normals[ic][1];
                    let nz = normals[ia][2] + normals[ib][2] + normals[ic][2];
                    if cx * nx + cy * ny + cz * nz >= 0.0 {
                        indices.push(ia as u32);
                        indices.push(ib as u32);
                        indices.push(ic as u32);
                    } else {
                        indices.push(ia as u32);
                        indices.push(ic as u32);
                        indices.push(ib as u32);
                    }
                };

                // Read StripHeader_t (27 bytes packed) to handle both TRILIST (0x01) and TRISTRIP (0x02)
                let strips_base = usize::try_from(sg_off as isize + strip_rel as isize).ok();
                let mut emitted_from_strips = false;
                if let Some(sb) = strips_base {
                    if num_strips > 0 && sb + num_strips * 27 <= vtx.len() {
                        emitted_from_strips = true;
                        for st_idx in 0..num_strips {
                            let st_off = sb + st_idx * 27;
                            let st_num_idx = ri32(vtx, st_off).unwrap_or(0).max(0) as usize;
                            let st_idx_off = ri32(vtx, st_off + 4).unwrap_or(0).max(0) as usize;
                            let st_flags = vtx[st_off + 18];
                            if st_idx_off + st_num_idx > num_indices || st_num_idx < 3 {
                                continue;
                            }
                            if (st_flags & 0x02) != 0 {
                                // STRIP_IS_TRISTRIP
                                for k in 0..st_num_idx.saturating_sub(2) {
                                    let i0 = ru16(vtx, indices_off + (st_idx_off + k) * 2)? as u32;
                                    let i1 = ru16(vtx, indices_off + (st_idx_off + k + 1) * 2)? as u32;
                                    let i2 = ru16(vtx, indices_off + (st_idx_off + k + 2) * 2)? as u32;
                                    push_oriented_tri(&mut indices, i0, i1, i2);
                                }
                            } else {
                                // STRIP_IS_TRILIST
                                for t in 0..(st_num_idx / 3) {
                                    let i0 = ru16(vtx, indices_off + (st_idx_off + t * 3) * 2)? as u32;
                                    let i1 = ru16(vtx, indices_off + (st_idx_off + t * 3 + 1) * 2)? as u32;
                                    let i2 = ru16(vtx, indices_off + (st_idx_off + t * 3 + 2) * 2)? as u32;
                                    push_oriented_tri(&mut indices, i0, i1, i2);
                                }
                            }
                        }
                    }
                }

                if !emitted_from_strips {
                    for t in 0..(num_indices / 3) {
                        let i0 = ru16(vtx, indices_off + (t * 3) * 2)? as u32;
                        let i1 = ru16(vtx, indices_off + (t * 3 + 1) * 2)? as u32;
                        let i2 = ru16(vtx, indices_off + (t * 3 + 2) * 2)? as u32;
                        push_oriented_tri(&mut indices, i0, i1, i2);
                    }
                }
            }

            if !indices.is_empty() {
                out_meshes.push(PropSubMesh {
                    material_index: mat_idx,
                    bodypart_name: bodypart_name.clone(),
                    positions,
                    normals,
                    uvs,
                    bone_indices,
                    bone_weights,
                    indices,
                });
            }
        }
    }

    if out_meshes.is_empty() {
        return None;
    }

    Some(ParsedStaticModel {
        materials,
        skin_table,
        bones,
        meshes: out_meshes,
    })
}

fn parse_mdl_bones(mdl: &[u8]) -> Vec<ParsedMdlBone> {
    if mdl.len() < 164 {
        return Vec::new();
    }
    let num_bones = ri32(mdl, 156).unwrap_or(0).max(0).min(256) as usize;
    let bone_idx = ri32(mdl, 160).unwrap_or(0).max(0) as usize;
    let mut bones = Vec::with_capacity(num_bones);
    for i in 0..num_bones {
        let o = bone_idx + i * 216;
        if o + 144 > mdl.len() {
            break;
        }
        let name_rel = ri32(mdl, o).unwrap_or(0);
        let name = usize::try_from(o as isize + name_rel as isize)
            .ok()
            .and_then(|pos| read_cstr(mdl, pos))
            .unwrap_or_default();
        let parent = ri32(mdl, o + 4).unwrap_or(-1);
        let pos = [
            rf32(mdl, o + 32).unwrap_or(0.0),
            rf32(mdl, o + 36).unwrap_or(0.0),
            rf32(mdl, o + 40).unwrap_or(0.0),
        ];
        let quat = [
            rf32(mdl, o + 44).unwrap_or(0.0),
            rf32(mdl, o + 48).unwrap_or(0.0),
            rf32(mdl, o + 52).unwrap_or(0.0),
            rf32(mdl, o + 56).unwrap_or(1.0),
        ];
        let rot = [
            rf32(mdl, o + 60).unwrap_or(0.0),
            rf32(mdl, o + 64).unwrap_or(0.0),
            rf32(mdl, o + 68).unwrap_or(0.0),
        ];
        let pos_scale = [
            rf32(mdl, o + 72).unwrap_or(0.0),
            rf32(mdl, o + 76).unwrap_or(0.0),
            rf32(mdl, o + 80).unwrap_or(0.0),
        ];
        let rot_scale = [
            rf32(mdl, o + 84).unwrap_or(0.0),
            rf32(mdl, o + 88).unwrap_or(0.0),
            rf32(mdl, o + 92).unwrap_or(0.0),
        ];
        let mut pose_to_bone = [0.0f32; 12];
        for k in 0..12 {
            pose_to_bone[k] = rf32(mdl, o + 96 + k * 4).unwrap_or(0.0);
        }
        bones.push(ParsedMdlBone {
            name,
            parent,
            pos,
            quat,
            rot,
            pos_scale,
            rot_scale,
            pose_to_bone,
        });
    }
    bones
}

fn parse_vvd_lod0(vvd: &[u8]) -> Option<Vec<VvdVertex>> {
    // vertexFileHeader_t (64 bytes):
    //  0: id ("IDSV"), 4: version (4), 8: checksum (i32), 12: numLODs (i32)
    // 16..48: numLODVertexes[8] (8 x i32)
    // 48: numFixups (i32), 52: fixupTableStart (i32), 56: vertexDataStart (i32), 60: tangentDataStart (i32)
    if vvd.len() < 64 || &vvd[0..4] != b"IDSV" {
        return None;
    }
    let lod0_count = ri32(vvd, 16)?.max(0) as usize;
    let num_fixups = ri32(vvd, 48)?.max(0).min(4096) as usize;
    let fixup_start = ri32(vvd, 52)?.max(0) as usize;
    let vert_start = ri32(vvd, 56)?.max(0) as usize;

    if lod0_count == 0 || lod0_count > 500_000 || vert_start >= vvd.len() {
        return None;
    }
    let max_file_verts = (vvd.len() - vert_start) / 48;

    let read_vert = |raw_idx: usize| -> Option<VvdVertex> {
        if raw_idx >= max_file_verts {
            return None;
        }
        // mstudiovertex_t (48 bytes):
        // +0..12 weight[3], +12..15 bone[3], +15 numbones
        // +16..28 vecPosition, +28..40 vecNormal, +40..48 vecTexCoord
        let off = vert_start + raw_idx * 48;
        let nb = vvd[off + 15].clamp(1, 3) as usize;
        let b0 = vvd[off + 12];
        let b1 = if nb >= 2 { vvd[off + 13] } else { 0 };
        let b2 = if nb >= 3 { vvd[off + 14] } else { 0 };
        let mut w0 = rf32(vvd, off)?.max(0.0);
        let mut w1 = if nb >= 2 { rf32(vvd, off + 4)?.max(0.0) } else { 0.0 };
        let mut w2 = if nb >= 3 { rf32(vvd, off + 8)?.max(0.0) } else { 0.0 };
        let sum = w0 + w1 + w2;
        if sum > 1e-5 {
            w0 /= sum;
            w1 /= sum;
            w2 /= sum;
        } else {
            w0 = 1.0;
            w1 = 0.0;
            w2 = 0.0;
        }
        Some(VvdVertex {
            pos: [rf32(vvd, off + 16)?, rf32(vvd, off + 20)?, rf32(vvd, off + 24)?],
            norm: [rf32(vvd, off + 28)?, rf32(vvd, off + 32)?, rf32(vvd, off + 36)?],
            uv: [rf32(vvd, off + 40)?, rf32(vvd, off + 44)?],
            bone_indices: [b0, b1, b2, 0],
            bone_weights: [w0, w1, w2, 0.0],
        })
    };

    if num_fixups == 0 {
        let count = lod0_count.min(max_file_verts);
        let mut verts = Vec::with_capacity(count);
        for i in 0..count {
            verts.push(read_vert(i)?);
        }
        return Some(verts);
    }

    // Apply vertexFileFixup_t table (12 bytes each: +0 lod, +4 sourceVertexID, +8 numVertexes)
    let mut verts = Vec::with_capacity(lod0_count);
    for f in 0..num_fixups {
        let f_off = fixup_start + f * 12;
        if f_off + 12 > vvd.len() {
            break;
        }
        let lod = ri32(vvd, f_off)?;
        let src_id = ri32(vvd, f_off + 4)?.max(0) as usize;
        let count = ri32(vvd, f_off + 8)?.max(0) as usize;
        if lod >= 0 {
            let safe_count = count.min(max_file_verts.saturating_sub(src_id));
            for k in 0..safe_count {
                if verts.len() >= lod0_count {
                    break;
                }
                if let Some(v) = read_vert(src_id + k) {
                    verts.push(v);
                }
            }
        }
    }
    Some(verts)
}

/// Computes Source Engine `AngleMatrix` rotation matrix for `QAngle(pitch, yaw, roll)` in degrees.
/// Source applies `Rz(yaw) * Ry(pitch) * Rx(roll)`.
pub fn source_angle_matrix(pitch_deg: f32, yaw_deg: f32, roll_deg: f32) -> [[f32; 3]; 3] {
    let p = pitch_deg * PI / 180.0;
    let y = yaw_deg * PI / 180.0;
    let r = roll_deg * PI / 180.0;

    let (sp, cp) = p.sin_cos();
    let (sy, cy) = y.sin_cos();
    let (sr, cr) = r.sin_cos();

    let sr_sp = sr * sp;
    let cr_sp = cr * sp;

    [
        [cp * cy, sr_sp * cy - cr * sy, cr_sp * cy + sr * sy],
        [cp * sy, sr_sp * sy + cr * cy, cr_sp * sy - sr * cy],
        [-sp, sr * cp, cr * cp],
    ]
}

#[inline]
pub fn transform_point(m: &[[f32; 3]; 3], origin: [f32; 3], p: [f32; 3]) -> [f32; 3] {
    [
        m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2] + origin[0],
        m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2] + origin[1],
        m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2] + origin[2],
    ]
}

#[inline]
pub fn transform_normal(m: &[[f32; 3]; 3], n: [f32; 3]) -> [f32; 3] {
    let x = m[0][0] * n[0] + m[0][1] * n[1] + m[0][2] * n[2];
    let y = m[1][0] * n[0] + m[1][1] * n[1] + m[1][2] * n[2];
    let z = m[2][0] * n[0] + m[2][1] * n[1] + m[2][2] * n[2];
    let len = (x * x + y * y + z * z).sqrt();
    if len > 1e-6 {
        [x / len, y / len, z / len]
    } else {
        [0.0, 0.0, 1.0]
    }
}

/// Compiles a standalone TF2 StudioModel (player, weapon, or cosmetic) from local TF2 VPKs
/// into a cached browser-ready bundle (`manifest.json`, `geometry.bin`, optional `animations.bin`,
/// and `textures/{i}.png`).
pub fn compile_standalone_mdl_to_bundle(
    model_key: &str,
    model_vpk_path: &str,
    skin: i32,
    vpk_paths: &[PathBuf],
    loose_roots: &[PathBuf],
    out_dir: &Path,
) -> Result<StandaloneModelManifest> {
    let manifest_path = out_dir.join("manifest.json");
    if manifest_path.is_file() && out_dir.join("geometry.bin").is_file() {
        if let Ok(raw) = fs::read_to_string(&manifest_path) {
            if let Ok(m) = serde_json::from_str::<StandaloneModelManifest>(&raw) {
                let anims_ok = match model_key {
                    "soldier" | "soldier_blu" | "demo" | "demo_blu" => m.animations.len() >= 10,
                    "pov_soldier_arms" | "pov_demo_arms" => m.animations.len() >= 12,
                    "pov_rocketlauncher" | "pov_stickybomb" | "pov_grenadelauncher" => {
                        m.animations.len() >= 3
                    }
                    _ => true,
                };
                if m.version == STANDALONE_MODEL_VERSION && anims_ok {
                    return Ok(m);
                }
            }
        }
    }

    let vpks = VpkCollection::open_all(vpk_paths);
    let resolver = AssetResolver::new_without_pack(loose_roots.to_vec(), vpks);
    let parsed = load_static_model(&resolver, model_vpk_path)
        .ok_or_else(|| anyhow!("Could not load TF2 model '{model_vpk_path}' from local VPKs"))?;

    fs::create_dir_all(out_dir)?;
    let tex_dir = out_dir.join("textures");
    fs::create_dir_all(&tex_dir)?;

    struct SkinnedBucket {
        material_id: u32,
        bodypart_name: String,
        pos: Vec<f32>,
        norm: Vec<f32>,
        uv: Vec<f32>,
        skin_idx: Vec<u8>,
        skin_wt: Vec<f32>,
        idx: Vec<u32>,
    }

    let mut mat_map: HashMap<String, u32> = HashMap::new();
    let mut mat_names: Vec<String> = Vec::new();
    let mut bucket_map: HashMap<(u32, String), usize> = HashMap::new();
    let mut buckets: Vec<SkinnedBucket> = Vec::new();
    let mut bounds_min = [f32::INFINITY; 3];
    let mut bounds_max = [f32::NEG_INFINITY; 3];
    let max_bone = parsed.bones.len().saturating_sub(1).min(255) as u8;

    for sub in &parsed.meshes {
        let raw_mat = parsed.material_for_skin(sub.material_index, skin);
        let mat_name = normalize_material_name(raw_mat);
        let mat_id = if let Some(&id) = mat_map.get(&mat_name) {
            id
        } else {
            let id = mat_names.len() as u32;
            mat_map.insert(mat_name.clone(), id);
            mat_names.push(mat_name.clone());
            id
        };

        let bkey = (mat_id, sub.bodypart_name.clone());
        let b_idx = if let Some(&bi) = bucket_map.get(&bkey) {
            bi
        } else {
            let bi = buckets.len();
            bucket_map.insert(bkey, bi);
            buckets.push(SkinnedBucket {
                material_id: mat_id,
                bodypart_name: sub.bodypart_name.clone(),
                pos: Vec::new(),
                norm: Vec::new(),
                uv: Vec::new(),
                skin_idx: Vec::new(),
                skin_wt: Vec::new(),
                idx: Vec::new(),
            });
            bi
        };

        let b = &mut buckets[b_idx];
        let base_v = (b.pos.len() / 3) as u32;
        for vi in 0..sub.positions.len() {
            let p = sub.positions[vi];
            for k in 0..3 {
                if p[k] < bounds_min[k] {
                    bounds_min[k] = p[k];
                }
                if p[k] > bounds_max[k] {
                    bounds_max[k] = p[k];
                }
            }
            b.pos.extend_from_slice(&p);
            b.norm.extend_from_slice(&sub.normals[vi]);
            b.uv.extend_from_slice(&sub.uvs[vi]);
            let bi_arr = sub.bone_indices[vi];
            b.skin_idx.extend_from_slice(&[
                bi_arr[0].min(max_bone),
                bi_arr[1].min(max_bone),
                bi_arr[2].min(max_bone),
                bi_arr[3].min(max_bone),
            ]);
            b.skin_wt.extend_from_slice(&sub.bone_weights[vi]);
        }
        for &idx in &sub.indices {
            b.idx.push(base_v + idx);
        }
    }

    let mut materials = Vec::with_capacity(mat_names.len());
    for (idx, name) in mat_names.iter().enumerate() {
        let (vmt, vtf_opt) = resolver.resolve_material(name);
        let mut texture_url = None;
        if let Some(vtf_bytes) = vtf_opt {
            if let Some((w, h, rgba)) = decode_vtf_to_rgba(vtf_bytes) {
                if let Some(img) = RgbaImage::from_raw(w, h, rgba) {
                    let out_png = tex_dir.join(format!("{idx}.png"));
                    if img.save(&out_png).is_ok() {
                        texture_url = Some(format!("/api/tf2/models/{model_key}/textures/{idx}.png"));
                    }
                }
            }
        }
        let fallback_color = if name.contains("eye") {
            [32, 34, 40]
        } else {
            [140, 144, 152]
        };
        materials.push(StandaloneModelMaterial {
            id: idx as u32,
            name: name.clone(),
            texture_url,
            fallback_color,
            no_cull: vmt.no_cull,
            alpha_test: vmt.alpha_test,
            alpha_test_reference: if vmt.alpha_test {
                vmt.alpha_test_reference.unwrap_or(0.5)
            } else {
                0.0
            },
            translucent: vmt.translucent,
            additive: vmt.additive,
        });
    }

    let mut all_pos: Vec<f32> = Vec::new();
    let mut all_norm: Vec<f32> = Vec::new();
    let mut all_uv: Vec<f32> = Vec::new();
    let mut all_skin_idx: Vec<u8> = Vec::new();
    let mut all_skin_wt: Vec<f32> = Vec::new();
    let mut all_idx: Vec<u32> = Vec::new();
    let mut mesh_groups = Vec::new();

    for b in buckets {
        if b.idx.is_empty() {
            continue;
        }
        let vert_base = (all_pos.len() / 3) as u32;
        let index_offset = all_idx.len() as u32;
        let index_count = b.idx.len() as u32;
        all_pos.extend_from_slice(&b.pos);
        all_norm.extend_from_slice(&b.norm);
        all_uv.extend_from_slice(&b.uv);
        all_skin_idx.extend_from_slice(&b.skin_idx);
        all_skin_wt.extend_from_slice(&b.skin_wt);
        all_idx.extend(b.idx.iter().map(|&i| i + vert_base));
        mesh_groups.push(StandaloneMeshGroup {
            material_id: b.material_id,
            bodypart_name: b.bodypart_name,
            index_offset,
            index_count,
        });
    }

    let vertex_count = (all_pos.len() / 3) as u32;
    let index_count = all_idx.len() as u32;
    if !bounds_min[0].is_finite() {
        bounds_min = [-16.0, 0.0, -16.0];
        bounds_max = [16.0, 80.0, 16.0];
    }

    let has_skin: u32 = if !parsed.bones.is_empty() { 1 } else { 0 };
    let mut bin = Vec::with_capacity(
        20 + all_pos.len() * 4
            + all_norm.len() * 4
            + all_uv.len() * 4
            + if has_skin == 1 {
                all_skin_idx.len() + all_skin_wt.len() * 4
            } else {
                0
            }
            + all_idx.len() * 4,
    );
    bin.extend_from_slice(STANDALONE_MODEL_MAGIC);
    bin.extend_from_slice(&STANDALONE_MODEL_VERSION.to_le_bytes());
    bin.extend_from_slice(&vertex_count.to_le_bytes());
    bin.extend_from_slice(&index_count.to_le_bytes());
    bin.extend_from_slice(&has_skin.to_le_bytes());
    for slice in [&all_pos, &all_norm, &all_uv] {
        for &v in slice {
            bin.extend_from_slice(&v.to_le_bytes());
        }
    }
    if has_skin == 1 {
        bin.extend_from_slice(&all_skin_idx);
        for &w in &all_skin_wt {
            bin.extend_from_slice(&w.to_le_bytes());
        }
    }
    for &i in &all_idx {
        bin.extend_from_slice(&i.to_le_bytes());
    }
    fs::write(out_dir.join("geometry.bin"), bin).context("write standalone model geometry.bin")?;

    // Decode canonical TF2 player animations for soldier & demo models
    let mut animations = Vec::new();
    let mut animations_url = None;
    let anim_spec: Option<(&str, &[(&str, &str)])> = match model_key {
        "pov_soldier_arms" => Some((
            "models/weapons/c_models/c_soldier_animations.mdl",
            &[
                // Rocket launchers (stock, jumper, beggar's, direct hit, black box, liberty, air strike)
                ("rl_idle", "@dh_idle"),
                ("rl_fire", "@dh_fire"),
                ("rl_draw", "@dh_draw"),
                ("rl_reload_start", "@dh_reload_start"),
                ("rl_reload_loop", "@dh_reload_loop"),
                ("rl_reload_finish", "@dh_reload_finish"),
                // The Original (center-fire Quake RPG)
                ("orig_idle", "@bet_idle"),
                ("orig_fire", "@bet_fire"),
                ("orig_draw", "@bet_draw"),
                ("orig_reload_start", "@bet_reload_start"),
                ("orig_reload_loop", "@bet_reload_loop"),
                ("orig_reload_finish", "@bet_reload_finish"),
                // Cow Mangler 5000 reload override
                ("mangler_reload_start", "@mangler_reload_start"),
                ("mangler_reload_loop", "@mangler_reload_loop"),
                ("mangler_reload_finish", "@mangler_reload_finish"),
                // Soldier shotguns (stock, reserve shooter, panic attack)
                ("sg_idle", "@idle"),
                ("sg_fire", "@fire"),
                ("sg_draw", "@draw"),
                ("sg_reload_start", "@reload_start"),
                ("sg_reload_loop", "@reload_loop"),
                ("sg_reload_end", "@reload_end"),
                // Soldier melee (shovel, market gardener)
                ("melee_idle", "@s_idle"),
                ("melee_fire", "@s_swing_a"),
                ("melee_draw", "@s_draw"),
            ],
        )),
        "pov_demo_arms" => Some((
            "models/weapons/c_models/c_demo_animations.mdl",
            &[
                // Stickybomb launchers (stock, sticky jumper, scottish resistance, quickiebomb)
                ("sb_idle", "@sb_idle"),
                ("sb_fire", "@sb_fire"),
                ("sb_draw", "@sb_draw"),
                ("sb_reload_start", "@sb_reload_start"),
                ("sb_reload_loop", "@sb_reload_loop"),
                ("sb_reload_end", "@sb_reload_end"),
                // Grenade launchers (stock, iron bomber, loose cannon)
                ("gl_idle", "@g_idle"),
                ("gl_fire", "@g_fire"),
                ("gl_draw", "@g_draw"),
                ("gl_reload_start", "@g_reload_start"),
                ("gl_reload_loop", "@g_reload_loop"),
                ("gl_reload_end", "@g_reload_end"),
                // Loch-n-Load reload override
                ("loch_reload_start", "@loch_reload_start"),
                ("loch_reload_loop", "@loch_reload_loop"),
                ("loch_reload_end", "@loch_reload_end"),
                // Demoman melee (bottle)
                ("melee_idle", "@b_idle"),
                ("melee_fire", "@b_swing_a"),
                ("melee_draw", "@b_draw"),
            ],
        )),
        "pov_rocketlauncher" => Some((
            model_vpk_path,
            &[
                ("idle", "@idle"),
                ("fire", "@fire"),
                ("draw", "@draw"),
                ("reload_start", "@reload_start"),
                ("reload_loop", "@reload_loop"),
                ("reload_finish", "@reload_finish"),
            ],
        )),
        "pov_stickybomb" | "pov_grenadelauncher" => Some((
            model_vpk_path,
            &[
                ("idle", "@idle"),
                ("fire", "@fire"),
                ("draw", "@draw"),
                ("reload_start", "@reload_start"),
                ("reload_loop", "@reload_loop"),
                ("reload_end", "@reload_end"),
            ],
        )),
        "soldier" | "soldier_blu" => Some((
            "models/player/soldier_animations.mdl",
            &[
                ("stand", "@stand_primary"),
                ("run", "a_runn_primary"),
                ("airwalk", "@airwalk_primary"),
                ("crouch_idle", "@crouch_primary"),
                ("crouch_walk", "a_crouch_walkn_primary"),
                // Shotgun (secondary) poses for accurate 3rd-person holding
                ("stand_secondary", "@stand_secondary"),
                ("run_secondary", "a_runn_secondary"),
                ("airwalk_secondary", "@airwalk_secondary"),
                ("crouch_idle_secondary", "@crouch_secondary"),
                ("crouch_walk_secondary", "a_crouch_walkn_crouch_walk_secondary"),
            ],
        )),
        "demo" | "demo_blu" => Some((
            "models/player/demo_animations.mdl",
            &[
                ("stand", "@stand_secondary"),
                ("run", "a_runn_secondary"),
                ("airwalk", "@airwalk_secondary"),
                ("crouch_idle", "@crouch_secondary"),
                ("crouch_walk", "a_crouch_walkn_crouch_walk_secondary"),
                // Grenade launcher (primary) poses for accurate 3rd-person holding
                ("stand_primary", "@stand_primary"),
                ("run_primary", "a_runn_primary"),
                ("airwalk_primary", "@airwalk_primary"),
                ("crouch_idle_primary", "@crouch_primary"),
                ("crouch_walk_primary", "a_crouch_walkn_primary"),
            ],
        )),
        _ => None,
    };

    if let Some((anim_mdl_path, clip_specs)) = anim_spec {
        if let Some(anim_bytes) = resolver.read_asset(anim_mdl_path) {
            if let Some((clips, anim_bin)) =
                compile_player_animations(&anim_bytes, &parsed.bones, clip_specs)
            {
                if fs::write(out_dir.join("animations.bin"), anim_bin).is_ok() {
                    animations = clips;
                    animations_url = Some(format!("/api/tf2/models/{model_key}/animations.bin"));
                }
            }
        }
    }

    let bones: Vec<StandaloneBoneInfo> = parsed
        .bones
        .into_iter()
        .map(|b| StandaloneBoneInfo {
            name: b.name,
            parent: b.parent,
            pos: b.pos,
            quat: b.quat,
            pose_to_bone: b.pose_to_bone,
        })
        .collect();

    let manifest = StandaloneModelManifest {
        version: STANDALONE_MODEL_VERSION,
        key: model_key.to_string(),
        bounds_min,
        bounds_max,
        vertex_count,
        index_count,
        materials,
        mesh_groups,
        bones,
        animations,
        animations_url,
    };
    fs::write(&manifest_path, serde_json::to_string_pretty(&manifest)?)
        .context("write standalone model manifest.json")?;

    Ok(manifest)
}

fn compile_player_animations(
    anim_mdl: &[u8],
    player_bones: &[ParsedMdlBone],
    clip_specs: &[(&str, &str)],
) -> Option<(Vec<StandaloneAnimClip>, Vec<u8>)> {
    if anim_mdl.len() < 260 || &anim_mdl[0..4] != b"IDST" || player_bones.is_empty() {
        return None;
    }
    let abones = parse_mdl_bones(anim_mdl);
    if abones.is_empty() {
        return None;
    }

    let mut player_bone_map: HashMap<String, usize> = HashMap::new();
    for (i, b) in player_bones.iter().enumerate() {
        player_bone_map.insert(b.name.to_ascii_lowercase(), i);
    }
    let mut anim_to_player: Vec<Option<usize>> = Vec::with_capacity(abones.len());
    for b in &abones {
        anim_to_player.push(player_bone_map.get(&b.name.to_ascii_lowercase()).copied());
    }

    let num_anims = ri32(anim_mdl, 180)?.max(0).min(4096) as usize;
    let anim_idx_off = ri32(anim_mdl, 184)?.max(0) as usize;

    // Index all animation descriptions by lowercase name
    let mut anim_by_name: HashMap<String, usize> = HashMap::new();
    for i in 0..num_anims {
        let o = anim_idx_off + i * 100;
        if o + 100 > anim_mdl.len() {
            break;
        }
        let nrel = ri32(anim_mdl, o + 4).unwrap_or(0);
        if let Ok(npos) = usize::try_from(o as isize + nrel as isize) {
            if let Some(nm) = read_cstr(anim_mdl, npos) {
                anim_by_name.entry(nm.to_ascii_lowercase()).or_insert(i);
            }
        }
    }

    let num_player_bones = player_bones.len();
    let mut clips: Vec<StandaloneAnimClip> = Vec::new();
    let mut all_floats: Vec<f32> = Vec::new();

    for &(clip_name, target_anim_name) in clip_specs {
        let Some(&aidx) = anim_by_name.get(target_anim_name) else {
            continue;
        };
        let o = anim_idx_off + aidx * 100;
        let fps = rf32(anim_mdl, o + 8).unwrap_or(30.0).max(1.0);
        let num_frames = ri32(anim_mdl, o + 16).unwrap_or(0).max(0).min(240) as usize;
        let anim_block = ri32(anim_mdl, o + 52).unwrap_or(0);
        let anim_rel = ri32(anim_mdl, o + 56).unwrap_or(0);
        if num_frames == 0 || anim_block != 0 || anim_rel == 0 {
            continue;
        }
        let Ok(anim_off) = usize::try_from(o as isize + anim_rel as isize) else {
            continue;
        };
        if anim_off >= anim_mdl.len() {
            continue;
        }

        let float_offset = all_floats.len() as u32;
        for frame in 0..num_frames {
            let mut p_pos: Vec<[f32; 3]> = player_bones.iter().map(|b| b.pos).collect();
            let mut p_quat: Vec<[f32; 4]> = player_bones.iter().map(|b| b.quat).collect();

            // Seed with anim_mdl default pose for mapped bones first
            for (ai, ab) in abones.iter().enumerate() {
                if let Some(pi) = anim_to_player[ai] {
                    p_pos[pi] = ab.pos;
                    p_quat[pi] = ab.quat;
                }
            }

            let mut cur = anim_off;
            let mut guard = 0usize;
            while cur + 4 <= anim_mdl.len() && guard < 256 {
                guard += 1;
                let bone = anim_mdl[cur] as usize;
                let flags = anim_mdl[cur + 1];
                let next_off = ri16(anim_mdl, cur + 2).unwrap_or(0);
                if bone >= abones.len() {
                    break;
                }

                let mut p = cur + 4;
                let mut decoded_quat: Option<[f32; 4]> = None;
                let mut decoded_pos: Option<[f32; 3]> = None;

                if (flags & 0x20) != 0 {
                    // STUDIO_ANIM_RAWROT2 (Quaternion64)
                    if let Some(q) = decode_quat64(anim_mdl, p) {
                        decoded_quat = Some(q);
                    }
                    p += 8;
                } else if (flags & 0x02) != 0 {
                    // STUDIO_ANIM_RAWROT (Quaternion48)
                    if let Some(q) = decode_quat48(anim_mdl, p) {
                        decoded_quat = Some(q);
                    }
                    p += 6;
                } else if (flags & 0x08) != 0 {
                    // STUDIO_ANIM_ANIMROT (RLE Euler channels)
                    let ab = &abones[bone];
                    let mut r = ab.rot;
                    for c in 0..3 {
                        let ch_off = ri16(anim_mdl, p + c * 2).unwrap_or(0);
                        if ch_off != 0 {
                            if let Ok(voff) = usize::try_from(p as isize + ch_off as isize) {
                                r[c] += extract_anim_value(anim_mdl, voff, frame) as f32 * ab.rot_scale[c];
                            }
                        }
                    }
                    decoded_quat = Some(source_euler_to_quat(r[0], r[1], r[2]));
                    p += 6;
                }

                if (flags & 0x01) != 0 {
                    // STUDIO_ANIM_RAWPOS (3x IEEE float16)
                    if let (Some(u0), Some(u1), Some(u2)) =
                        (ru16(anim_mdl, p), ru16(anim_mdl, p + 2), ru16(anim_mdl, p + 4))
                    {
                        decoded_pos = Some([decode_f16(u0), decode_f16(u1), decode_f16(u2)]);
                    }
                } else if (flags & 0x04) != 0 {
                    // STUDIO_ANIM_ANIMPOS (RLE pos channels)
                    let ab = &abones[bone];
                    let mut pos = ab.pos;
                    for c in 0..3 {
                        let ch_off = ri16(anim_mdl, p + c * 2).unwrap_or(0);
                        if ch_off != 0 {
                            if let Ok(voff) = usize::try_from(p as isize + ch_off as isize) {
                                pos[c] += extract_anim_value(anim_mdl, voff, frame) as f32 * ab.pos_scale[c];
                            }
                        }
                    }
                    decoded_pos = Some(pos);
                }

                if let Some(pi) = anim_to_player[bone] {
                    if let Some(q) = decoded_quat {
                        p_quat[pi] = q;
                    }
                    if let Some(pos) = decoded_pos {
                        p_pos[pi] = pos;
                    }
                }

                if next_off <= 0 {
                    break;
                }
                cur += next_off as usize;
            }

            for pi in 0..num_player_bones {
                all_floats.extend_from_slice(&p_pos[pi]);
                all_floats.extend_from_slice(&p_quat[pi]);
            }
        }

        clips.push(StandaloneAnimClip {
            name: clip_name.to_string(),
            fps,
            frame_count: num_frames as u32,
            float_offset,
        });
    }

    if clips.is_empty() {
        return None;
    }

    let mut anim_bin = Vec::with_capacity(12 + all_floats.len() * 4);
    anim_bin.extend_from_slice(STANDALONE_ANIM_MAGIC);
    anim_bin.extend_from_slice(&1u32.to_le_bytes());
    anim_bin.extend_from_slice(&(num_player_bones as u32).to_le_bytes());
    for &f in &all_floats {
        anim_bin.extend_from_slice(&f.to_le_bytes());
    }
    Some((clips, anim_bin))
}

fn source_euler_to_quat(rx: f32, ry: f32, rz: f32) -> [f32; 4] {
    let (sx, cx) = (rx * 0.5).sin_cos();
    let (sy, cy) = (ry * 0.5).sin_cos();
    let (sz, cz) = (rz * 0.5).sin_cos();
    [
        sx * cy * cz - cx * sy * sz,
        cx * sy * cz + sx * cy * sz,
        cx * cy * sz - sx * sy * cz,
        cx * cy * cz + sx * sy * sz,
    ]
}

fn decode_quat64(b: &[u8], off: usize) -> Option<[f32; 4]> {
    let val = ru64(b, off)?;
    let xi = (val & 0x1F_FFFF) as i64;
    let yi = ((val >> 21) & 0x1F_FFFF) as i64;
    let zi = ((val >> 42) & 0x1F_FFFF) as i64;
    let wneg = (val >> 63) & 1 != 0;
    let x = ((xi - 1_048_576) as f64 / 1_048_576.5) as f32;
    let y = ((yi - 1_048_576) as f64 / 1_048_576.5) as f32;
    let z = ((zi - 1_048_576) as f64 / 1_048_576.5) as f32;
    let mut w = (1.0 - x * x - y * y - z * z).max(0.0).sqrt();
    if wneg {
        w = -w;
    }
    Some([x, y, z, w])
}

fn decode_quat48(b: &[u8], off: usize) -> Option<[f32; 4]> {
    let x16 = ru16(b, off)? as i32;
    let y16 = ru16(b, off + 2)? as i32;
    let z16 = ru16(b, off + 4)?;
    let x = (x16 - 32768) as f32 / 32768.0;
    let y = (y16 - 32768) as f32 / 32768.0;
    let z = ((z16 & 0x7FFF) as i32 - 16384) as f32 / 16384.0;
    let mut w = (1.0 - x * x - y * y - z * z).max(0.0).sqrt();
    if (z16 & 0x8000) != 0 {
        w = -w;
    }
    Some([x, y, z, w])
}

fn decode_f16(u: u16) -> f32 {
    let sign = if (u & 0x8000) != 0 { -1.0f32 } else { 1.0f32 };
    let exp = ((u >> 10) & 0x1F) as i32;
    let mant = (u & 0x3FF) as f32;
    if exp == 0 {
        sign * (mant / 1024.0) * 2.0f32.powi(-14)
    } else if exp == 31 {
        0.0
    } else {
        sign * (1.0 + mant / 1024.0) * 2.0f32.powi(exp - 15)
    }
}

fn extract_anim_value(b: &[u8], base_off: usize, frame: usize) -> i16 {
    let mut k = frame;
    let mut off = base_off;
    let mut guard = 0usize;
    while off + 2 <= b.len() && guard < 1024 {
        guard += 1;
        let valid = b[off] as usize;
        let total = b[off + 1] as usize;
        if total == 0 {
            return 0;
        }
        if k < total {
            let idx = if valid > 0 { k.min(valid - 1) } else { 0 };
            return ri16(b, off + (idx + 1) * 2).unwrap_or(0);
        }
        k -= total;
        off += (valid + 1) * 2;
    }
    0
}
