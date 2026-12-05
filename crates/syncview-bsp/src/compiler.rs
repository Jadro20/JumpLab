use crate::lightmap::{build_lightmap_atlas, PackedRect};
use crate::mdl::{load_static_model, source_angle_matrix, transform_normal, transform_point, ParsedStaticModel};
use crate::vmt::{decode_vtf_to_rgba, normalize_material_name, AssetResolver};
use crate::vpk::VpkCollection;
use anyhow::{Context, Result};
use image::RgbaImage;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use tracing::{debug, info};
use vbsp::{BrushFlags, Bsp, Face, Handle, TextureFlags, TextureInfo, Vector};

pub const MAP_GEO_MAGIC: &[u8; 4] = b"SYNM";
pub const MAP_SKY_MAGIC: &[u8; 4] = b"SKYO";
pub const MAP_TRIG_MAGIC: &[u8; 4] = b"SYNT";
pub const MAP_BUNDLE_VERSION: u32 = 7;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapCheckpoint {
    pub name: String,
    pub origin: [f32; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapMaterialManifest {
    pub id: u32,
    pub name: String,
    pub texture_url: Option<String>,
    pub fallback_color: [u8; 3],
    pub translucent: bool,
    pub alpha_test: bool,
    #[serde(default)]
    pub no_cull: bool,
    #[serde(default)]
    pub shader_kind: String, // "standard" | "water" | "unlit"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshGroupManifest {
    pub material_id: u32,
    pub index_offset: u32,
    pub index_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapBundleManifest {
    pub version: u32,
    pub map_name: String,
    pub bounds_min: [f32; 3],
    pub bounds_max: [f32; 3],
    pub lightmap_width: u32,
    pub lightmap_height: u32,
    pub has_lightmap: bool,
    pub materials: Vec<MapMaterialManifest>,
    pub mesh_groups: Vec<MeshGroupManifest>,
    pub vertex_count: u32,
    pub index_count: u32,
    #[serde(default)]
    pub skybox_vertex_count: u32,
    #[serde(default)]
    pub skybox_index_count: u32,
    pub trigger_vertex_count: u32,
    pub bsp_source: String,
    #[serde(default)]
    pub skybox_name: Option<String>,
    /// 6 skybox PNG URLs in Three.js CubeTextureLoader order: [+X, -X, +Y, -Y, +Z, -Z].
    #[serde(default)]
    pub skybox_urls: Option<[String; 6]>,
    #[serde(default)]
    pub checkpoints: Vec<MapCheckpoint>,
    #[serde(default)]
    pub static_prop_count: u32,
}

struct MaterialBucket {
    positions: Vec<f32>,
    normals: Vec<f32>,
    uv1: Vec<f32>,
    uv2: Vec<f32>,
    indices: Vec<u32>,
}

impl MaterialBucket {
    fn new() -> Self {
        Self {
            positions: Vec::new(),
            normals: Vec::new(),
            uv1: Vec::new(),
            uv2: Vec::new(),
            indices: Vec::new(),
        }
    }

    fn push_triangle(
        &mut self,
        p: [[f32; 3]; 3],
        n: [[f32; 3]; 3],
        t1: [[f32; 2]; 3],
        t2: [[f32; 2]; 3],
    ) {
        let base = (self.positions.len() / 3) as u32;
        for i in 0..3 {
            self.positions.extend_from_slice(&p[i]);
            self.normals.extend_from_slice(&n[i]);
            self.uv1.extend_from_slice(&t1[i]);
            self.uv2.extend_from_slice(&t2[i]);
        }
        self.indices.push(base);
        self.indices.push(base + 1);
        self.indices.push(base + 2);
    }
}

/// Compiles a Source `.bsp` file into a cached browser-ready map bundle:
/// `manifest.json`, `geometry.bin`, `lightmap.png`, `triggers.bin`, and `textures/{id}.png`.
pub fn compile_bsp_to_bundle(
    map_name: &str,
    bsp_path: &Path,
    bsp_source: &str,
    vpk_paths: &[PathBuf],
    loose_roots: &[PathBuf],
    out_dir: &Path,
) -> Result<MapBundleManifest> {
    info!("Compiling BSP {} -> {}", bsp_path.display(), out_dir.display());
    let bsp_bytes = read_bsp_bytes(bsp_path)?;
    let bsp = read_bsp_tolerant(&bsp_bytes).context("parse VBSP")?;

    fs::create_dir_all(out_dir)?;
    let tex_dir = out_dir.join("textures");
    if tex_dir.is_dir() {
        let _ = fs::remove_dir_all(&tex_dir);
    }
    fs::create_dir_all(&tex_dir)?;

    // 1. Build Source lightmap atlas from LUMP_LIGHTING_HDR / LUMP_LIGHTING
    let atlas = build_lightmap_atlas(&bsp_bytes, &bsp.faces)?;
    atlas
        .image
        .save(out_dir.join("lightmap.png"))
        .context("save lightmap.png")?;

    // 2. Parse entity lump to identify skybox, checkpoints, visible brush entities & triggers
    let parsed_ents = parse_bsp_entities(&bsp);

    // 3. Collect faces from worldspawn (model 0) + visible brush entities
    let mut material_map: HashMap<String, u32> = HashMap::new();
    let mut material_names: Vec<String> = Vec::new();
    let mut material_reflectivity: Vec<[u8; 3]> = Vec::new();
    let mut material_trans: Vec<bool> = Vec::new();
    let mut material_warp: Vec<bool> = Vec::new();
    let mut buckets: Vec<MaterialBucket> = Vec::new();
    let mut sky_positions: Vec<f32> = Vec::new();
    let mut sky_indices: Vec<u32> = Vec::new();

    let mut bounds_min = [f32::INFINITY; 3];
    let mut bounds_max = [f32::NEG_INFINITY; 3];

    let mut models_to_render: Vec<(usize, [f32; 3])> = vec![(0, [0.0, 0.0, 0.0])];
    models_to_render.extend(parsed_ents.visible_brush_models);

    let mut visited_models = HashSet::new();

    for (model_idx, model_origin) in models_to_render {
        if !visited_models.insert(model_idx) {
            continue;
        }
        let Some(model) = bsp.models.get(model_idx) else {
            continue;
        };
        let face_start = model.first_face as usize;
        let face_end = (face_start + model.face_count as usize).min(bsp.faces.len());

        for face_idx in face_start..face_end {
            let Some(face) = bsp.face(face_idx) else {
                continue;
            };
            if face.texture_info < 0 || (face.texture_info as usize) >= bsp.textures_info.len() {
                continue;
            }
            let tex = face.texture();
            if is_skybox_face(&tex) {
                if (model_idx == 0 || !parsed_ents.doors.contains(&model_idx))
                    && face.displacement().is_none()
                {
                    emit_skybox_planar_face(&face, model_origin, &mut sky_positions, &mut sky_indices);
                }
                continue;
            }
            if !should_render_face(&tex) {
                continue;
            }

            let mat_name = normalize_material_name(tex.name());
            let mat_id = if let Some(&id) = material_map.get(&mat_name) {
                id
            } else {
                let id = material_names.len() as u32;
                material_map.insert(mat_name.clone(), id);
                material_names.push(mat_name.clone());
                let refl = tex.texture_data().reflectivity;
                let fallback = reflectivity_to_color(refl, &mat_name);
                material_reflectivity.push(fallback);
                material_trans.push(tex.flags.intersects(TextureFlags::TRANS | TextureFlags::WARP));
                material_warp.push(tex.flags.contains(TextureFlags::WARP));
                buckets.push(MaterialBucket::new());
                id
            };

            let lm_rect = atlas.face_rects.get(face_idx).copied().flatten();
            let bucket = &mut buckets[mat_id as usize];

            if let Some(disp) = face.displacement() {
                emit_displacement_face(
                    &face,
                    &disp,
                    &tex,
                    model_origin,
                    lm_rect,
                    atlas.width,
                    atlas.height,
                    bucket,
                    &mut bounds_min,
                    &mut bounds_max,
                );
            } else {
                emit_planar_face(
                    &face,
                    &tex,
                    model_origin,
                    lm_rect,
                    atlas.width,
                    atlas.height,
                    bucket,
                    &mut bounds_min,
                    &mut bounds_max,
                );
            }
        }
    }

    // 4. Open asset resolver (BSP pakfile -> loose TF2 dirs -> Steam VPKs)
    let vpks = VpkCollection::open_all(vpk_paths);
    let pak_slice = extract_pakfile_slice(&bsp_bytes);
    let resolver = AssetResolver::new(&bsp.pack, pak_slice, loose_roots.to_vec(), vpks);

    // 4a. Compile static props (`prop_static`) into the same material buckets with uv2 = [-1, -1]
    let mut model_cache: HashMap<String, Option<ParsedStaticModel>> = HashMap::new();
    let mut static_prop_count: u32 = 0;

    for prop in bsp.static_props() {
        let model_name = prop.model().to_string();
        if model_name.is_empty() {
            continue;
        }
        let parsed_opt = model_cache
            .entry(model_name.clone())
            .or_insert_with(|| load_static_model(&resolver, &model_name));
        let Some(model) = parsed_opt else {
            continue;
        };

        let rot = source_angle_matrix(prop.angles.pitch, prop.angles.yaw, prop.angles.roll);
        let origin = [prop.origin.x, prop.origin.y, prop.origin.z];
        let skin = prop.skin;
        static_prop_count += 1;

        for sub in &model.meshes {
            let mat_raw = model.material_for_skin(sub.material_index, skin);
            let mat_name = normalize_material_name(mat_raw);
            let mat_id = if let Some(&id) = material_map.get(&mat_name) {
                id
            } else {
                let id = material_names.len() as u32;
                material_map.insert(mat_name.clone(), id);
                material_names.push(mat_name.clone());
                material_reflectivity.push([165, 165, 168]);
                material_trans.push(false);
                material_warp.push(false);
                buckets.push(MaterialBucket::new());
                id
            };

            let bucket = &mut buckets[mat_id as usize];
            let base_v = (bucket.positions.len() / 3) as u32;

            for vi in 0..sub.positions.len() {
                let wp = transform_point(&rot, origin, sub.positions[vi]);
                let wn = transform_normal(&rot, sub.normals[vi]);
                expand_bounds(&mut bounds_min, &mut bounds_max, wp);
                bucket.positions.extend_from_slice(&wp);
                bucket.normals.extend_from_slice(&wn);
                bucket.uv1.extend_from_slice(&sub.uvs[vi]);
                // uv2.x < 0 flags static prop shading in BspScene fragment shader
                bucket.uv2.extend_from_slice(&[-1.0, -1.0]);
            }
            for &idx in &sub.indices {
                bucket.indices.push(base_v + idx);
            }
        }
    }

    // 4a-2. Compile visible `prop_dynamic` / `prop_dynamic_override` entities (cap points, doors, scenery)
    for dprop in &parsed_ents.dynamic_props {
        let parsed_opt = model_cache
            .entry(dprop.model.clone())
            .or_insert_with(|| load_static_model(&resolver, &dprop.model));
        let Some(model) = parsed_opt else {
            continue;
        };

        let rot = source_angle_matrix(dprop.angles[0], dprop.angles[1], dprop.angles[2]);
        let origin = dprop.origin;
        let skin = dprop.skin;
        let scale = dprop.scale;
        static_prop_count += 1;

        for sub in &model.meshes {
            let mat_raw = model.material_for_skin(sub.material_index, skin);
            let mat_name = normalize_material_name(mat_raw);
            let mat_id = if let Some(&id) = material_map.get(&mat_name) {
                id
            } else {
                let id = material_names.len() as u32;
                material_map.insert(mat_name.clone(), id);
                material_names.push(mat_name.clone());
                material_reflectivity.push([165, 165, 168]);
                material_trans.push(false);
                material_warp.push(false);
                buckets.push(MaterialBucket::new());
                id
            };

            let bucket = &mut buckets[mat_id as usize];
            let base_v = (bucket.positions.len() / 3) as u32;

            for vi in 0..sub.positions.len() {
                let local_p = [
                    sub.positions[vi][0] * scale,
                    sub.positions[vi][1] * scale,
                    sub.positions[vi][2] * scale,
                ];
                let wp = transform_point(&rot, origin, local_p);
                let wn = transform_normal(&rot, sub.normals[vi]);
                expand_bounds(&mut bounds_min, &mut bounds_max, wp);
                bucket.positions.extend_from_slice(&wp);
                bucket.normals.extend_from_slice(&wn);
                bucket.uv1.extend_from_slice(&sub.uvs[vi]);
                bucket.uv2.extend_from_slice(&[-1.0, -1.0]);
            }
            for &idx in &sub.indices {
                bucket.indices.push(base_v + idx);
            }
        }
    }

    // 4b. Extract skybox 6 faces from worldspawn.skyname
    let skybox_urls = parsed_ents
        .skyname
        .as_deref()
        .and_then(|sky| build_skybox_faces(&resolver, map_name, sky, out_dir));

    // 4c. Extract typed trigger & playerclip wireframes
    let mut tele_lines: Vec<f32> = Vec::new();
    let mut other_trig_lines: Vec<f32> = Vec::new();
    for (model_idx, model_origin, is_teleport) in parsed_ents.trigger_models {
        let dest = if is_teleport {
            &mut tele_lines
        } else {
            &mut other_trig_lines
        };
        emit_brush_model_edges(&bsp, model_idx, model_origin, dest);
    }
    let clip_lines = extract_playerclip_edges(&bsp);

    // 5. Resolve materials & decode VTF textures (world + static props)

    let mut materials_manifest = Vec::with_capacity(material_names.len());
    let mut resolved_tex_count = 0usize;

    for (idx, name) in material_names.iter().enumerate() {
        let (vmt, vtf_opt) = resolver.resolve_material(name);
        let mut texture_url = None;

        if !vmt.nodraw && !vmt.is_water {
            if let Some(vtf_bytes) = vtf_opt {
                if let Some((w, h, rgba)) = decode_vtf_to_rgba(vtf_bytes) {
                    if let Some(img) = RgbaImage::from_raw(w, h, rgba) {
                        let out_png = tex_dir.join(format!("{idx}.png"));
                        if img.save(&out_png).is_ok() {
                            texture_url = Some(format!("/api/maps/{map_name}/textures/{idx}.png"));
                            resolved_tex_count += 1;
                        }
                    }
                }
            }
        }

        let mut fallback = material_reflectivity[idx];
        let is_water_name = name.contains("water") || name.contains("slime");
        let is_light_name = name.starts_with("lights/");
        let is_tools_black = name == "tools/toolsblack";
        let is_tools_white = name == "tools/toolswhite";

        let shader_kind = if is_tools_black {
            fallback = [6, 6, 8];
            texture_url = None;
            "unlit".to_string()
        } else if is_tools_white {
            fallback = [245, 245, 248];
            texture_url = None;
            "unlit".to_string()
        } else if vmt.is_water
            || material_warp[idx]
            || (is_water_name && (material_trans[idx] || vmt.translucent || texture_url.is_none()))
        {
            if let Some(fc) = vmt.fog_color {
                fallback = [
                    (fc[0] * 255.0).round() as u8,
                    (fc[1] * 255.0).round() as u8,
                    (fc[2] * 255.0).round() as u8,
                ];
            } else {
                fallback = [42, 92, 110];
            }
            "water".to_string()
        } else if vmt.is_unlit || (texture_url.is_none() && is_light_name) {
            if let Some(c) = vmt.color {
                fallback = [
                    (c[0] * 255.0).round() as u8,
                    (c[1] * 255.0).round() as u8,
                    (c[2] * 255.0).round() as u8,
                ];
            } else if name.contains("blue") {
                fallback = [110, 185, 255];
            } else if name.contains("white") {
                fallback = [245, 245, 250];
            } else if name.contains("amber") || name.contains("orange") || name.contains("yellow") {
                fallback = [255, 200, 110];
            }
            "unlit".to_string()
        } else {
            if let Some(c) = vmt.color {
                fallback = [
                    (fallback[0] as f32 * c[0]).round() as u8,
                    (fallback[1] as f32 * c[1]).round() as u8,
                    (fallback[2] as f32 * c[2]).round() as u8,
                ];
            }
            "standard".to_string()
        };

        materials_manifest.push(MapMaterialManifest {
            id: idx as u32,
            name: name.clone(),
            texture_url,
            fallback_color: fallback,
            translucent: !is_tools_black
                && !is_tools_white
                && (material_trans[idx] || vmt.translucent || shader_kind == "water"),
            alpha_test: vmt.alpha_test,
            no_cull: vmt.no_cull,
            shader_kind,
        });
    }

    // 6. Flatten all buckets into one contiguous BufferGeometry binary
    let mut all_positions: Vec<f32> = Vec::new();
    let mut all_normals: Vec<f32> = Vec::new();
    let mut all_uv1: Vec<f32> = Vec::new();
    let mut all_uv2: Vec<f32> = Vec::new();
    let mut all_indices: Vec<u32> = Vec::new();
    let mut mesh_groups: Vec<MeshGroupManifest> = Vec::new();

    for (mat_id, bucket) in buckets.into_iter().enumerate() {
        if bucket.indices.is_empty() {
            continue;
        }
        let vert_base = (all_positions.len() / 3) as u32;
        let idx_offset = all_indices.len() as u32;
        let idx_count = bucket.indices.len() as u32;

        all_positions.extend_from_slice(&bucket.positions);
        all_normals.extend_from_slice(&bucket.normals);
        all_uv1.extend_from_slice(&bucket.uv1);
        all_uv2.extend_from_slice(&bucket.uv2);
        all_indices.extend(bucket.indices.iter().map(|&i| i + vert_base));

        mesh_groups.push(MeshGroupManifest {
            material_id: mat_id as u32,
            index_offset: idx_offset,
            index_count: idx_count,
        });
    }

    let vertex_count = (all_positions.len() / 3) as u32;
    let index_count = all_indices.len() as u32;
    let skybox_vertex_count = (sky_positions.len() / 3) as u32;
    let skybox_index_count = sky_indices.len() as u32;

    if !bounds_min[0].is_finite() {
        bounds_min = [-512.0, -512.0, -512.0];
        bounds_max = [512.0, 512.0, 512.0];
    }

    // Write geometry.bin:
    //   [SYNM][version][vertex_count][index_count] + solid world/prop buffers
    //   [SKYO][skybox_vertex_count][skybox_index_count] + dedicated skybox-occluder buffers
    // Skybox occluder triangles are kept strictly outside solid buffers & meshGroups so
    // BspCollider / drone collision & LOS queries never see them.
    let mut geo_bin = Vec::with_capacity(
        16 + all_positions.len() * 4
            + all_normals.len() * 4
            + all_uv1.len() * 4
            + all_uv2.len() * 4
            + all_indices.len() * 4
            + 12
            + sky_positions.len() * 4
            + sky_indices.len() * 4,
    );
    geo_bin.extend_from_slice(MAP_GEO_MAGIC);
    geo_bin.extend_from_slice(&MAP_BUNDLE_VERSION.to_le_bytes());
    geo_bin.extend_from_slice(&vertex_count.to_le_bytes());
    geo_bin.extend_from_slice(&index_count.to_le_bytes());
    for slice in [&all_positions, &all_normals, &all_uv1, &all_uv2] {
        for &v in slice {
            geo_bin.extend_from_slice(&v.to_le_bytes());
        }
    }
    for &i in &all_indices {
        geo_bin.extend_from_slice(&i.to_le_bytes());
    }
    geo_bin.extend_from_slice(MAP_SKY_MAGIC);
    geo_bin.extend_from_slice(&skybox_vertex_count.to_le_bytes());
    geo_bin.extend_from_slice(&skybox_index_count.to_le_bytes());
    for &v in &sky_positions {
        geo_bin.extend_from_slice(&v.to_le_bytes());
    }
    for &i in &sky_indices {
        geo_bin.extend_from_slice(&i.to_le_bytes());
    }
    fs::write(out_dir.join("geometry.bin"), geo_bin).context("write geometry.bin")?;

    // Write typed triggers.bin (SYNT v1: teleports + other triggers + playerclips)
    let tele_verts = (tele_lines.len() / 3) as u32;
    let other_verts = (other_trig_lines.len() / 3) as u32;
    let clip_verts = (clip_lines.len() / 3) as u32;
    let mut trig_bin = Vec::with_capacity(
        20 + (tele_lines.len() + other_trig_lines.len() + clip_lines.len()) * 4,
    );
    trig_bin.extend_from_slice(MAP_TRIG_MAGIC);
    trig_bin.extend_from_slice(&1u32.to_le_bytes());
    trig_bin.extend_from_slice(&tele_verts.to_le_bytes());
    trig_bin.extend_from_slice(&other_verts.to_le_bytes());
    trig_bin.extend_from_slice(&clip_verts.to_le_bytes());
    for slice in [&tele_lines, &other_trig_lines, &clip_lines] {
        for &v in slice {
            trig_bin.extend_from_slice(&v.to_le_bytes());
        }
    }
    fs::write(out_dir.join("triggers.bin"), trig_bin).context("write triggers.bin")?;

    let manifest = MapBundleManifest {
        version: MAP_BUNDLE_VERSION,
        map_name: map_name.to_string(),
        bounds_min,
        bounds_max,
        lightmap_width: atlas.width,
        lightmap_height: atlas.height,
        has_lightmap: atlas.has_lighting,
        materials: materials_manifest,
        mesh_groups,
        vertex_count,
        index_count,
        skybox_vertex_count,
        skybox_index_count,
        trigger_vertex_count: tele_verts + other_verts + clip_verts,
        bsp_source: bsp_source.to_string(),
        skybox_name: parsed_ents.skyname,
        skybox_urls,
        checkpoints: parsed_ents.checkpoints,
        static_prop_count,
    };

    fs::write(
        out_dir.join("manifest.json"),
        serde_json::to_string_pretty(&manifest)?,
    )
    .context("write manifest.json")?;

    info!(
        "Compiled {}: {} verts, {} tris, {} skybox tris, {} static props, {} checkpoints, skybox={}, {}/{} VTF textures resolved, lightmap {}x{}",
        map_name,
        vertex_count,
        index_count / 3,
        skybox_index_count / 3,
        static_prop_count,
        manifest.checkpoints.len(),
        manifest.skybox_urls.is_some(),
        resolved_tex_count,
        manifest.materials.len(),
        atlas.width,
        atlas.height
    );

    Ok(manifest)
}

fn read_bsp_bytes(bsp_path: &Path) -> Result<Vec<u8>> {
    let mut bsp_bytes = fs::read(bsp_path).with_context(|| format!("read {}", bsp_path.display()))?;
    // Auto-decompress if a .bsp.bz2 archive was saved/renamed as .bsp
    if bsp_bytes.starts_with(b"BZh") {
        use std::io::Read;
        info!("Detected bzip2-compressed BSP at {}, decompressing...", bsp_path.display());
        let mut decoder = bzip2::read::BzDecoder::new(bsp_bytes.as_slice());
        let mut decompressed = Vec::new();
        decoder
            .read_to_end(&mut decompressed)
            .context("decompress bzip2-encoded BSP")?;
        bsp_bytes = decompressed;
    }
    if !bsp_bytes.starts_with(b"VBSP") {
        anyhow::bail!(
            "File {} is not a valid Source VBSP map (bad header bytes)",
            bsp_path.display()
        );
    }
    Ok(bsp_bytes)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DroneBrushFaces {
    pub model: usize,
    pub triangles: Vec<[f32; 3]>,
    pub non_solid: bool,
    pub soft_sightline: bool,
}

/// Reuse the world compiler's triangulation so existing bundles can identify individual
/// movable brush faces without regenerating their geometry or textures.
pub fn read_drone_brush_faces(path: &Path) -> Result<Vec<DroneBrushFaces>> {
    let bytes = read_bsp_bytes(path)?;
    let bsp = read_bsp_tolerant(&bytes).context("parse drone brush models")?;
    let mut brushes = Vec::new();
    let entities = parse_bsp_entities(&bsp);
    for (idx, origin) in entities.visible_brush_models {
        let non_solid = entities.non_solid.contains_key(&idx);
        if !non_solid && !entities.doors.contains(&idx) { continue; }
        let Some(model) = bsp.models.get(idx) else { continue };
        let mut bucket = MaterialBucket::new();
        let mut min = [f32::INFINITY; 3];
        let mut max = [f32::NEG_INFINITY; 3];
        for face_index in model.first_face..model.first_face + model.face_count {
            let Some(face) = bsp.face(face_index as usize) else { continue };
            if face.texture_info < 0 || face.texture_info as usize >= bsp.textures_info.len() { continue; }
            let tex = face.texture();
            if should_render_face(&tex) && face.displacement().is_none() {
                emit_planar_face(&face, &tex, origin, None, 1, 1, &mut bucket, &mut min, &mut max);
            }
        }
        let triangles = bucket.positions.chunks_exact(3).map(|p| [p[0], p[1], p[2]]).collect();
        brushes.push(DroneBrushFaces {
            model: idx, triangles, non_solid,
            soft_sightline: entities.non_solid.get(&idx).copied().unwrap_or(false),
        });
    }
    Ok(brushes)
}

fn is_skybox_face_raw(flags: TextureFlags, name: &str) -> bool {
    if flags.intersects(TextureFlags::SKY | TextureFlags::SKY2D) {
        return true;
    }
    let lower = name.to_ascii_lowercase();
    lower == "tools/toolsskybox" || lower == "tools/toolsskybox2d"
}

fn is_skybox_face(tex: &Handle<'_, TextureInfo>) -> bool {
    is_skybox_face_raw(tex.flags, tex.name())
}

fn should_render_face_raw(flags: TextureFlags, name: &str) -> bool {
    if flags.intersects(
        TextureFlags::SKY
            | TextureFlags::SKY2D
            | TextureFlags::NODRAW
            | TextureFlags::TRIGGER
            | TextureFlags::HINT
            | TextureFlags::SKIP,
    ) {
        return false;
    }
    let lower = name.to_ascii_lowercase();
    if lower.starts_with("tools/")
        && lower != "tools/toolsblack"
        && lower != "tools/toolswhite"
    {
        return false;
    }
    true
}

fn should_render_face(tex: &Handle<'_, TextureInfo>) -> bool {
    should_render_face_raw(tex.flags, tex.name())
}

fn emit_skybox_planar_face(
    face: &Handle<'_, Face>,
    origin: [f32; 3],
    positions: &mut Vec<f32>,
    indices: &mut Vec<u32>,
) {
    let verts: Vec<Vector> = face.vertices().map(|v| v.position).collect();
    if verts.len() < 3 {
        return;
    }
    let base = (positions.len() / 3) as u32;
    for v in &verts {
        positions.push(v.x + origin[0]);
        positions.push(v.y + origin[1]);
        positions.push(v.z + origin[2]);
    }
    // Same CCW front-facing winding as `emit_planar_face`: `[v0, verts[i + 1], verts[i]]`
    for i in 1..verts.len() - 1 {
        indices.push(base);
        indices.push(base + (i + 1) as u32);
        indices.push(base + i as u32);
    }
}

fn compute_lightmap_uv(
    pos: Vector,
    face: &Face,
    tex: &TextureInfo,
    lm_rect: Option<PackedRect>,
    atlas_w: u32,
    atlas_h: u32,
) -> [f32; 2] {
    let Some(rect) = lm_rect else {
        return [0.5, 0.5];
    };
    let s = tex.light_map_scale[0] * pos.x
        + tex.light_map_scale[1] * pos.y
        + tex.light_map_scale[2] * pos.z
        + tex.light_map_scale[3]
        - face.light_map_texture_min[0] as f32;
    let t = tex.light_map_transform[0] * pos.x
        + tex.light_map_transform[1] * pos.y
        + tex.light_map_transform[2] * pos.z
        + tex.light_map_transform[3]
        - face.light_map_texture_min[1] as f32;

    let u = (rect.x as f32 + s.clamp(0.0, rect.w as f32 - 1.0) + 0.5) / atlas_w as f32;
    let v = (rect.y as f32 + t.clamp(0.0, rect.h as f32 - 1.0) + 0.5) / atlas_h as f32;
    [u, v]
}

#[allow(clippy::too_many_arguments)]
fn emit_planar_face(
    face: &Handle<'_, Face>,
    tex: &Handle<'_, TextureInfo>,
    origin: [f32; 3],
    lm_rect: Option<PackedRect>,
    atlas_w: u32,
    atlas_h: u32,
    bucket: &mut MaterialBucket,
    bounds_min: &mut [f32; 3],
    bounds_max: &mut [f32; 3],
) {
    let verts: Vec<Vector> = face.vertices().map(|v| v.position).collect();
    if verts.len() < 3 {
        return;
    }

    let raw_n = face.normal();
    let fallback_n = [raw_n.x, raw_n.y, raw_n.z];

    // Source BSP face edges are ALWAYS wound clockwise when viewed from the front side,
    // so `[v0, verts[i + 1], verts[i]]` is ALWAYS counter-clockwise outward-facing
    // regardless of `face.side` (which only indicates BSP split-plane side).
    let v0 = verts[0];
    for i in 1..verts.len() - 1 {
        let tri = [v0, verts[i + 1], verts[i]];
        let p = [
            add3([tri[0].x, tri[0].y, tri[0].z], origin),
            add3([tri[1].x, tri[1].y, tri[1].z], origin),
            add3([tri[2].x, tri[2].y, tri[2].z], origin),
        ];
        for pt in &p {
            expand_bounds(bounds_min, bounds_max, *pt);
        }
        let edge_n = cross3(sub3(p[1], p[0]), sub3(p[2], p[0]));
        let n = if dot3(edge_n, edge_n) > 1e-8 {
            normalize3(edge_n)
        } else {
            fallback_n
        };
        let t1 = [tex.uv(tri[0]), tex.uv(tri[1]), tex.uv(tri[2])];
        let t2 = [
            compute_lightmap_uv(tri[0], face, tex, lm_rect, atlas_w, atlas_h),
            compute_lightmap_uv(tri[1], face, tex, lm_rect, atlas_w, atlas_h),
            compute_lightmap_uv(tri[2], face, tex, lm_rect, atlas_w, atlas_h),
        ];
        bucket.push_triangle(p, [n, n, n], t1, t2);
    }
}

#[allow(clippy::too_many_arguments)]
fn emit_displacement_face(
    face: &Handle<'_, Face>,
    disp: &Handle<'_, vbsp::DisplacementInfo>,
    tex: &Handle<'_, TextureInfo>,
    origin: [f32; 3],
    lm_rect: Option<PackedRect>,
    atlas_w: u32,
    atlas_h: u32,
    bucket: &mut MaterialBucket,
    bounds_min: &mut [f32; 3],
    bounds_max: &mut [f32; 3],
) {
    let base_verts: Vec<Vector> = face.vertices().map(|v| v.position).collect();
    if base_verts.len() != 4 {
        return;
    }

    // Rotate corners so corner[0] matches displacement start_position
    let mut corners = [base_verts[0], base_verts[1], base_verts[2], base_verts[3]];
    let start_idx = corners
        .iter()
        .enumerate()
        .min_by(|(_, a), (_, b)| {
            let da = (a.x - disp.start_position.x).powi(2)
                + (a.y - disp.start_position.y).powi(2)
                + (a.z - disp.start_position.z).powi(2);
            let db = (b.x - disp.start_position.x).powi(2)
                + (b.y - disp.start_position.y).powi(2)
                + (b.z - disp.start_position.z).powi(2);
            da.total_cmp(&db)
        })
        .map(|(i, _)| i)
        .unwrap_or(0);
    corners.rotate_left(start_idx);

    let steps = 1usize << (disp.power as u32);
    let grid_n = steps + 1;
    let disp_verts: Vec<_> = disp.displacement_vertices().collect();
    if disp_verts.len() < grid_n * grid_n {
        return;
    }

    let step_scale = 1.0 / (steps as f32);
    let mut grid_pos = Vec::with_capacity(grid_n * grid_n);
    let mut grid_uv1 = Vec::with_capacity(grid_n * grid_n);
    let mut grid_uv2 = Vec::with_capacity(grid_n * grid_n);

    for row in 0..grid_n {
        let fr = row as f32 * step_scale;
        let e0 = lerp_vec(corners[0], corners[1], fr);
        let e1 = lerp_vec(corners[3], corners[2], fr);
        for col in 0..grid_n {
            let fc = col as f32 * step_scale;
            let base_p = lerp_vec(e0, e1, fc);
            let dv = disp_verts[row * grid_n + col].displacement();
            let final_p = [
                base_p.x + dv.x + origin[0],
                base_p.y + dv.y + origin[1],
                base_p.z + dv.z + origin[2],
            ];
            expand_bounds(bounds_min, bounds_max, final_p);
            grid_pos.push(final_p);
            grid_uv1.push(tex.uv(base_p));
            grid_uv2.push(compute_lightmap_uv(base_p, face, tex, lm_rect, atlas_w, atlas_h));
        }
    }

    let raw_n = face.normal();
    let face_n = [raw_n.x, raw_n.y, raw_n.z];

    let idx = |r: usize, c: usize| r * grid_n + c;
    for r in 0..steps {
        for c in 0..steps {
            let i00 = idx(r, c);
            let i10 = idx(r + 1, c);
            let i11 = idx(r + 1, c + 1);
            let i01 = idx(r, c + 1);

            for tri_idx in [[i00, i10, i01], [i10, i11, i01]] {
                let a = tri_idx[0];
                let mut b = tri_idx[1];
                let mut d = tri_idx[2];
                let mut n = normalize3(cross3(
                    sub3(grid_pos[b], grid_pos[a]),
                    sub3(grid_pos[d], grid_pos[a]),
                ));
                if dot3(n, face_n) < 0.0 {
                    std::mem::swap(&mut b, &mut d);
                    n = [-n[0], -n[1], -n[2]];
                }
                bucket.push_triangle(
                    [grid_pos[a], grid_pos[b], grid_pos[d]],
                    [n, n, n],
                    [grid_uv1[a], grid_uv1[b], grid_uv1[d]],
                    [grid_uv2[a], grid_uv2[b], grid_uv2[d]],
                );
            }
        }
    }
}

struct DynamicPropPlacement {
    model: String,
    origin: [f32; 3],
    angles: [f32; 3],
    skin: i32,
    scale: f32,
}

struct ParsedBspEntities {
    skyname: Option<String>,
    doors: HashSet<usize>,
    // Always-passable brush model -> translucent entity render mode.
    non_solid: HashMap<usize, bool>,
    visible_brush_models: Vec<(usize, [f32; 3])>,
    /// `(model_idx, origin, is_teleport)`
    trigger_models: Vec<(usize, [f32; 3], bool)>,
    checkpoints: Vec<MapCheckpoint>,
    dynamic_props: Vec<DynamicPropPlacement>,
}

fn parse_bsp_entities(bsp: &Bsp) -> ParsedBspEntities {
    let mut skyname = None;
    let mut visible = Vec::new();
    let mut doors = HashSet::new();
    let mut non_solid = HashMap::new();
    let mut triggers = Vec::new();
    let mut checkpoints = Vec::new();
    let mut dynamic_props = Vec::new();

    for ent in bsp.entities.iter() {
        let mut classname = None;
        let mut targetname = None;
        let mut model_idx = None;
        let mut model_path: Option<String> = None;
        let mut origin = [0.0f32; 3];
        let mut angles = [0.0f32; 3];
        let mut skin: i32 = 0;
        let mut scale: f32 = 1.0;
        let mut start_disabled = false;
        let mut rendermode: i32 = 0;
        let mut renderamt = 255;
        let mut never_solid = false;
        let mut ent_sky = None;

        for (k, v) in ent.properties() {
            match k {
                "classname" => classname = Some(v),
                "targetname" => targetname = Some(v),
                "skyname" => ent_sky = Some(v),
                "StartDisabled" | "startdisabled" => {
                    start_disabled = v.trim() == "1";
                }
                "rendermode" => {
                    rendermode = v.trim().parse::<i32>().unwrap_or(0);
                }
                "renderamt" => renderamt = v.trim().parse::<u8>().unwrap_or(255),
                key if key.eq_ignore_ascii_case("solidity") => never_solid = v.trim() == "1",
                "skin" => {
                    skin = v.trim().parse::<i32>().unwrap_or(0);
                }
                "modelscale" => {
                    if let Ok(s) = v.trim().parse::<f32>() {
                        if s.is_finite() && s > 0.05 && s < 20.0 {
                            scale = s;
                        }
                    }
                }
                "model" => {
                    if let Some(num) = v.strip_prefix('*') {
                        if let Ok(idx) = num.parse::<usize>() {
                            if idx > 0 {
                                model_idx = Some(idx);
                            }
                        }
                    } else {
                        let trimmed = v.trim();
                        if trimmed.to_ascii_lowercase().ends_with(".mdl") {
                            model_path = Some(trimmed.to_string());
                        }
                    }
                }
                "origin" => {
                    let nums: Vec<f32> = v
                        .split_whitespace()
                        .filter_map(|s| s.parse::<f32>().ok())
                        .collect();
                    if nums.len() == 3 {
                        origin = [nums[0], nums[1], nums[2]];
                    }
                }
                "angles" => {
                    let nums: Vec<f32> = v
                        .split_whitespace()
                        .filter_map(|s| s.parse::<f32>().ok())
                        .collect();
                    if nums.len() == 3 {
                        angles = [nums[0], nums[1], nums[2]];
                    }
                }
                _ => {}
            }
        }

        let Some(cls) = classname else {
            continue;
        };

        if cls == "worldspawn" {
            if let Some(sky) = ent_sky {
                let s = sky.trim();
                if !s.is_empty() {
                    skyname = Some(s.to_string());
                }
            }
            continue;
        }

        if cls == "info_teleport_destination" {
            if let Some(tname) = targetname {
                let clean = tname.trim();
                if !clean.is_empty() {
                    checkpoints.push(MapCheckpoint {
                        name: clean.to_string(),
                        origin,
                    });
                }
            }
            continue;
        }

        if matches!(cls, "prop_dynamic" | "prop_dynamic_override") {
            if !start_disabled && rendermode != 10 {
                if let Some(mpath) = model_path {
                    dynamic_props.push(DynamicPropPlacement {
                        model: mpath,
                        origin,
                        angles,
                        skin,
                        scale,
                    });
                }
            }
            continue;
        }

        let Some(mid) = model_idx else {
            continue;
        };
        match cls {
            "func_brush"
            | "func_illusionary"
            | "func_wall"
            | "func_wall_toggle"
            | "func_detail"
            | "func_door"
            | "func_door_rotating"
            | "func_movelinear"
            | "func_breakable"
            | "func_lod"
            | "func_respawnroomvisualizer" => {
                if !start_disabled && rendermode != 10 {
                    visible.push((mid, origin));
                    if cls == "func_illusionary" || (cls == "func_brush" && never_solid) {
                        non_solid.insert(mid, matches!(rendermode, 1..=5) && renderamt < 255);
                    }
                    if matches!(cls, "func_door" | "func_door_rotating") { doors.insert(mid); }
                }
            }
            "trigger_teleport" => {
                triggers.push((mid, origin, true));
            }
            "trigger_multiple" | "trigger_push" | "trigger_capture_area" => {
                triggers.push((mid, origin, false));
            }
            _ => {
                debug!("Skipping brush entity class {cls} (*{mid})");
            }
        }
    }

    // Deduplicate checkpoints with identical names and sort naturally (e.g. jump1, jump2, ..., jump10)
    let mut seen_cp = HashSet::new();
    checkpoints.retain(|c| seen_cp.insert(c.name.to_ascii_lowercase()));
    checkpoints.sort_by(|a, b| natural_cmp(&a.name, &b.name));

    ParsedBspEntities {
        skyname,
        visible_brush_models: visible,
        doors,
        non_solid,
        trigger_models: triggers,
        checkpoints,
        dynamic_props,
    }
}

fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let split_parts = |s: &str| -> (String, u32) {
        let lower = s.to_ascii_lowercase();
        let digits_start = lower
            .char_indices()
            .rev()
            .take_while(|(_, c)| c.is_ascii_digit())
            .last()
            .map(|(i, _)| i);
        match digits_start {
            Some(i) => (
                lower[..i].to_string(),
                lower[i..].parse::<u32>().unwrap_or(0),
            ),
            None => (lower, 0),
        }
    };
    let (pa, na) = split_parts(a);
    let (pb, nb) = split_parts(b);
    pa.cmp(&pb).then_with(|| na.cmp(&nb))
}

fn emit_brush_model_edges(bsp: &Bsp, model_idx: usize, origin: [f32; 3], out: &mut Vec<f32>) {
    let Some(model) = bsp.models.get(model_idx) else {
        return;
    };
    let face_start = model.first_face as usize;
    let face_end = (face_start + model.face_count as usize).min(bsp.faces.len());
    for face_idx in face_start..face_end {
        let Some(face) = bsp.face(face_idx) else {
            continue;
        };
        let verts: Vec<[f32; 3]> = face
            .vertices()
            .map(|v| [v.position.x + origin[0], v.position.y + origin[1], v.position.z + origin[2]])
            .collect();
        if verts.len() >= 3 {
            for i in 0..verts.len() {
                let a = verts[i];
                let b = verts[(i + 1) % verts.len()];
                out.extend_from_slice(&a);
                out.extend_from_slice(&b);
            }
        }
    }
}

/// Reconstructs wireframe polygon edges for all `BrushFlags::PLAYERCLIP` brushes
/// by clipping each brush side's plane against the brush's other half-spaces.
fn extract_playerclip_edges(bsp: &Bsp) -> Vec<f32> {
    let mut out = Vec::new();
    for brush in &bsp.brushes {
        if !brush.flags.contains(BrushFlags::PLAYERCLIP) {
            continue;
        }
        // Skip solid world brushes that also happen to have PLAYERCLIP
        if brush.flags.contains(BrushFlags::SOLID) {
            continue;
        }
        let start = brush.brush_side as usize;
        let end = (start + brush.num_brush_sides as usize).min(bsp.brush_sides.len());
        let mut planes: Vec<([f32; 3], f32)> = Vec::with_capacity(end - start);
        for side in &bsp.brush_sides[start..end] {
            if side.bevel != 0 {
                continue;
            }
            if let Some(pl) = bsp.planes.get(side.plane as usize) {
                planes.push(([pl.normal.x, pl.normal.y, pl.normal.z], pl.dist));
            }
        }
        if planes.len() < 4 {
            continue;
        }
        for i in 0..planes.len() {
            let mut poly = build_base_winding(planes[i].0, planes[i].1);
            for j in 0..planes.len() {
                if i == j {
                    continue;
                }
                poly = clip_polygon_halfspace(&poly, planes[j].0, planes[j].1);
                if poly.len() < 3 {
                    break;
                }
            }
            if poly.len() >= 3 {
                for k in 0..poly.len() {
                    let a = poly[k];
                    let b = poly[(k + 1) % poly.len()];
                    out.extend_from_slice(&a);
                    out.extend_from_slice(&b);
                }
            }
        }
    }
    out
}

fn build_base_winding(n: [f32; 3], dist: f32) -> Vec<[f32; 3]> {
    let up = if n[2].abs() < 0.9 {
        [0.0, 0.0, 1.0]
    } else {
        [1.0, 0.0, 0.0]
    };
    let u = normalize3(cross3(up, n));
    let v = cross3(n, u);
    let org = [n[0] * dist, n[1] * dist, n[2] * dist];
    let r = 65536.0f32;
    vec![
        [org[0] - u[0] * r + v[0] * r, org[1] - u[1] * r + v[1] * r, org[2] - u[2] * r + v[2] * r],
        [org[0] + u[0] * r + v[0] * r, org[1] + u[1] * r + v[1] * r, org[2] + u[2] * r + v[2] * r],
        [org[0] + u[0] * r - v[0] * r, org[1] + u[1] * r - v[1] * r, org[2] + u[2] * r - v[2] * r],
        [org[0] - u[0] * r - v[0] * r, org[1] - u[1] * r - v[1] * r, org[2] - u[2] * r - v[2] * r],
    ]
}

fn clip_polygon_halfspace(poly: &[[f32; 3]], n: [f32; 3], dist: f32) -> Vec<[f32; 3]> {
    const EPS: f32 = 0.05;
    let mut out = Vec::with_capacity(poly.len() + 1);
    let len = poly.len();
    for i in 0..len {
        let a = poly[i];
        let b = poly[(i + 1) % len];
        let da = dot3(a, n) - dist;
        let db = dot3(b, n) - dist;
        let inside_a = da <= EPS;
        let inside_b = db <= EPS;
        if inside_a {
            out.push(a);
        }
        if inside_a != inside_b {
            let t = da / (da - db);
            out.push([
                a[0] + (b[0] - a[0]) * t,
                a[1] + (b[1] - a[1]) * t,
                a[2] + (b[2] - a[2]) * t,
            ]);
        }
    }
    out
}

/// Decodes the 6 Source skybox VTF faces into uniform square `{out_dir}/skybox/*.png`
/// files and returns URLs in Three.js `CubeTextureLoader` order: `[+X, -X, +Y, -Y, +Z, -Z]`.
fn build_skybox_faces(
    resolver: &AssetResolver<'_>,
    map_name: &str,
    skyname: &str,
    out_dir: &Path,
) -> Option<[String; 6]> {
    let sky_dir = out_dir.join("skybox");
    fs::create_dir_all(&sky_dir).ok()?;

    // Source (x, y, z) -> Three.js (x, z, -y), and Three.js `backgroundCube` samples
    // `textureCube(envMap, vec3(-vWorldDir.x, vWorldDir.y, vWorldDir.z))` (flipEnvMap = -1):
    //   GL +X (world -X) = Source "rt"
    //   GL -X (world +X) = Source "lf"
    //   GL +Y (world +Y) = Source "up" (rotated 270 deg)
    //   GL -Y (world -Y) = Source "dn" (rotated 90 deg)
    //   GL +Z (world +Z) = Source "bk"
    //   GL -Z (world -Z) = Source "ft"
    let face_specs: [(&str, &str, u8); 6] = [
        ("px", "rt", 0), // GL +X (world -X)
        ("nx", "lf", 0), // GL -X (world +X)
        ("py", "up", 3), // GL +Y (rotate 270 deg)
        ("ny", "dn", 1), // GL -Y (rotate 90 deg)
        ("pz", "bk", 0), // GL +Z (world +Z)
        ("nz", "ft", 0), // GL -Z (world -Z)
    ];

    let mut decoded: Vec<(&str, RgbaImage)> = Vec::with_capacity(6);
    let mut target_size: u32 = 0;

    for (out_name, suffix, rot90) in face_specs {
        let mat_cand_1 = format!("skybox/{skyname}{suffix}");
        let mat_cand_2 = format!("skybox/{skyname}_hdr{suffix}");
        let (_, vtf_opt) = resolver.resolve_material(&mat_cand_1);
        let vtf_bytes = vtf_opt.or_else(|| resolver.resolve_material(&mat_cand_2).1)?;

        let (w, h, rgba) = decode_vtf_to_rgba(vtf_bytes)?;
        let mut img = RgbaImage::from_raw(w, h, rgba)?;
        // Source half-height sky textures (e.g. 512x256) stretch vertically in Three.js CubeTexture
        // unless padded to square; replicate the bottom horizon row cleanly if h < w.
        if h < w {
            let mut sq = RgbaImage::new(w, w);
            for y in 0..w {
                let sy = y.min(h - 1);
                for x in 0..w {
                    sq.put_pixel(x, y, *img.get_pixel(x, sy));
                }
            }
            img = sq;
        } else if w < h {
            img = image::imageops::resize(&img, h, h, image::imageops::FilterType::Triangle);
        }
        img = match rot90 {
            1 => image::imageops::rotate90(&img),
            2 => image::imageops::rotate180(&img),
            3 => image::imageops::rotate270(&img),
            _ => img,
        };
        target_size = target_size.max(img.width());
        decoded.push((out_name, img));
    }

    // WebGL2 requires ALL 6 cubemap faces to have identical square dimensions
    // (TF2 often ships tiny 16x16 `dn` textures which would otherwise make the cubemap incomplete/black!)
    let final_size = target_size.clamp(64, 512);
    let mut urls: Vec<String> = Vec::with_capacity(6);
    for (out_name, mut img) in decoded {
        if img.width() != final_size || img.height() != final_size {
            img = image::imageops::resize(
                &img,
                final_size,
                final_size,
                image::imageops::FilterType::Triangle,
            );
        }
        img.save(sky_dir.join(format!("{out_name}.png"))).ok()?;
        urls.push(format!("/api/maps/{map_name}/skybox/{out_name}.png"));
    }

    urls.try_into().ok()
}

fn reflectivity_to_color(r: Vector, mat_name: &str) -> [u8; 3] {
    if r.x > 0.01 || r.y > 0.01 || r.z > 0.01 {
        let to_u8 = |v: f32| (v.clamp(0.0, 1.0).powf(1.0 / 2.2) * 230.0 + 25.0).clamp(0.0, 255.0) as u8;
        return [to_u8(r.x), to_u8(r.y), to_u8(r.z)];
    }
    if mat_name.contains("orange") || mat_name.contains("measure") {
        [196, 128, 64]
    } else if mat_name.contains("blue") || mat_name.contains("blu") {
        [86, 124, 168]
    } else if mat_name.contains("red") {
        [168, 86, 86]
    } else if mat_name.contains("grass") || mat_name.contains("nature") {
        [96, 134, 82]
    } else {
        [142, 146, 152]
    }
}

#[inline]
fn lerp_vec(a: Vector, b: Vector, t: f32) -> Vector {
    Vector {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
    }
}

#[inline]
fn add3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

#[inline]
fn sub3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
fn cross3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline]
fn normalize3(v: [f32; 3]) -> [f32; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if l > 1e-6 {
        [v[0] / l, v[1] / l, v[2] / l]
    } else {
        [0.0, 0.0, 1.0]
    }
}

#[inline]
fn expand_bounds(min: &mut [f32; 3], max: &mut [f32; 3], p: [f32; 3]) {
    for i in 0..3 {
        if p[i] < min[i] {
            min[i] = p[i];
        }
        if p[i] > max[i] {
            max[i] = p[i];
        }
    }
}

fn read_raw_or_lzma_lump(bsp_bytes: &[u8], lump_idx: usize) -> Option<Vec<u8>> {
    if bsp_bytes.len() < 8 + 64 * 16 || &bsp_bytes[0..4] != b"VBSP" {
        return None;
    }
    let dir_off = 8 + lump_idx * 16;
    let offset = u32::from_le_bytes(bsp_bytes[dir_off..dir_off + 4].try_into().ok()?) as usize;
    let length = u32::from_le_bytes(bsp_bytes[dir_off + 4..dir_off + 8].try_into().ok()?) as usize;
    let ident = u32::from_le_bytes(bsp_bytes[dir_off + 12..dir_off + 16].try_into().ok()?);
    if length == 0 || offset + length > bsp_bytes.len() {
        return None;
    }
    let raw = &bsp_bytes[offset..offset + length];
    if ident == 0 {
        return Some(raw.to_vec());
    }
    if raw.len() > 17 && &raw[0..4] == b"LZMA" {
        let actual_size = u32::from_le_bytes(raw[4..8].try_into().ok()?) as u64;
        let lzma_size = u32::from_le_bytes(raw[8..12].try_into().ok()?) as usize;
        let payload_end = (17 + lzma_size).min(raw.len());
        let mut lzma_stream = Vec::with_capacity(13 + (payload_end - 17));
        lzma_stream.extend_from_slice(&raw[12..17]);
        lzma_stream.extend_from_slice(&actual_size.to_le_bytes());
        lzma_stream.extend_from_slice(&raw[17..payload_end]);
        let mut decompressed = Vec::with_capacity(actual_size as usize);
        if lzma_rs::lzma_decompress(&mut std::io::Cursor::new(&lzma_stream), &mut decompressed).is_ok() {
            return Some(decompressed);
        }
    }
    None
}

/// Sanitizes unused sentinel indices (e.g. `0xFFFF` in `LUMP_EDGES` left by BSP repackers/optimizers
/// on large maps like `jump_odyssey.bsp`) that Source Engine ignores but `vbsp::Bsp::validate` rejects.
fn sanitize_bsp_edge_sentinels(bsp_bytes: &[u8]) -> Option<Vec<u8>> {
    const LUMP_VERTICES: usize = 3;
    const LUMP_EDGES: usize = 12;

    let verts = read_raw_or_lzma_lump(bsp_bytes, LUMP_VERTICES)?;
    let nverts = verts.len() / 12;
    if nverts == 0 {
        return None;
    }
    let mut edges = read_raw_or_lzma_lump(bsp_bytes, LUMP_EDGES)?;
    let mut patched_count = 0usize;
    for chunk in edges.chunks_exact_mut(4) {
        let v0 = u16::from_le_bytes([chunk[0], chunk[1]]);
        let v1 = u16::from_le_bytes([chunk[2], chunk[3]]);
        if (v0 as usize) >= nverts {
            chunk[0] = 0;
            chunk[1] = 0;
            patched_count += 1;
        }
        if (v1 as usize) >= nverts {
            chunk[2] = 0;
            chunk[3] = 0;
            patched_count += 1;
        }
    }
    if patched_count == 0 {
        return None;
    }

    info!("Sanitized {patched_count} out-of-range sentinel edge vertex indices (nverts={nverts})");
    let mut out = bsp_bytes.to_vec();
    let new_off = out.len() as u32;
    let new_len = edges.len() as u32;
    out.extend_from_slice(&edges);

    let dir_off = 8 + LUMP_EDGES * 16;
    out[dir_off..dir_off + 4].copy_from_slice(&new_off.to_le_bytes());
    out[dir_off + 4..dir_off + 8].copy_from_slice(&new_len.to_le_bytes());
    // Clear fourCC/uncompressed-size ident so vbsp reads the appended uncompressed lump directly
    out[dir_off + 12..dir_off + 16].copy_from_slice(&0u32.to_le_bytes());
    Some(out)
}

fn read_bsp_tolerant(bsp_bytes: &[u8]) -> std::result::Result<Bsp, vbsp::BspError> {
    match Bsp::read(bsp_bytes) {
        Ok(bsp) => Ok(bsp),
        Err(vbsp::BspError::Validation(_)) => {
            if let Some(patched) = sanitize_bsp_edge_sentinels(bsp_bytes) {
                Bsp::read(&patched)
            } else {
                Bsp::read(bsp_bytes)
            }
        }
        Err(e) => Err(e),
    }
}

fn extract_pakfile_slice(bsp_bytes: &[u8]) -> Option<&[u8]> {
    const LUMP_PAKFILE: usize = 40;
    if bsp_bytes.len() < 8 + 64 * 16 || &bsp_bytes[0..4] != b"VBSP" {
        return None;
    }
    let dir_off = 8 + LUMP_PAKFILE * 16;
    let offset = u32::from_le_bytes(bsp_bytes[dir_off..dir_off + 4].try_into().ok()?) as usize;
    let length = u32::from_le_bytes(bsp_bytes[dir_off + 4..dir_off + 8].try_into().ok()?) as usize;
    if length == 0 || offset + length > bsp_bytes.len() {
        return None;
    }
    Some(&bsp_bytes[offset..offset + length])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skybox_faces_are_isolated_from_solid_world_faces() {
        let cases = [
            (TextureFlags::SKY, "tools/toolsskybox", true, false),
            (TextureFlags::SKY2D, "tools/toolsskybox2d", true, false),
            (TextureFlags::SKY | TextureFlags::NOLIGHT, "skybox/custom", true, false),
            (TextureFlags::empty(), "TOOLS/TOOLSSKYBOX", true, false),
            (TextureFlags::empty(), "tools/toolsskybox2d", true, false),
            (TextureFlags::NODRAW, "tools/toolsnodraw", false, false),
            (TextureFlags::empty(), "tools/toolsblack", false, true),
            (TextureFlags::empty(), "concrete/concretefloor001a", false, true),
        ];
        for (flags, name, expect_sky, expect_solid) in cases {
            assert_eq!(
                is_skybox_face_raw(flags, name),
                expect_sky,
                "is_skybox_face_raw mismatch for {name}"
            );
            assert_eq!(
                should_render_face_raw(flags, name),
                expect_solid,
                "should_render_face_raw mismatch for {name}"
            );
            assert!(
                !(is_skybox_face_raw(flags, name) && should_render_face_raw(flags, name)),
                "face {name} must never enter both skybox occluder and solid/collider geometry"
            );
        }
    }

    #[test]
    fn parses_jump_odyssey_with_sentinel_edges() {
        let Some(path) = std::env::var_os("SYNCVIEW_TEST_ODYSSEY_BSP") else {
            return;
        };
        if let Ok(bytes) = fs::read(Path::new(&path)) {
            let bsp = read_bsp_tolerant(&bytes).expect("jump_odyssey.bsp should parse cleanly");
            assert!(bsp.faces.len() > 1000);
            assert!(bsp.models.len() >= 1);
            let mut sky_face_count = 0usize;
            if let Some(world) = bsp.models.first() {
                let start = world.first_face as usize;
                let end = (start + world.face_count as usize).min(bsp.faces.len());
                for idx in start..end {
                    if let Some(face) = bsp.face(idx) {
                        if face.texture_info >= 0 && (face.texture_info as usize) < bsp.textures_info.len() {
                            if is_skybox_face(&face.texture()) {
                                sky_face_count += 1;
                            }
                        }
                    }
                }
            }
            assert!(sky_face_count > 0, "jump_odyssey should have world skybox faces");
            println!(
                "Parsed jump_odyssey.bsp OK: {} faces ({} skybox faces), {} vertices, {} static props",
                bsp.faces.len(),
                sky_face_count,
                bsp.vertices.len(),
                bsp.static_props().count()
            );
        }
    }
}
