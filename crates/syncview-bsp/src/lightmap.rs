use anyhow::Result;
use image::RgbaImage;
use std::io::Cursor;
use vbsp::Face;

const LUMP_LIGHTING: usize = 8;
const LUMP_LIGHTING_HDR: usize = 53;
const LUMP_FACES_HDR: usize = 58;

#[derive(Debug, Clone, Copy)]
pub struct PackedRect {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
}

pub struct LightmapAtlas {
    pub width: u32,
    pub height: u32,
    pub image: RgbaImage,
    pub face_rects: Vec<Option<PackedRect>>,
    pub has_lighting: bool,
}

fn read_lump_bytes(bsp_bytes: &[u8], lump_idx: usize) -> Option<Vec<u8>> {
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
    } else if raw.len() > 17 && &raw[0..4] == b"LZMA" {
        let actual_size = u32::from_le_bytes(raw[4..8].try_into().ok()?) as u64;
        let mut lzma_stream = Vec::with_capacity(13 + raw.len() - 17);
        lzma_stream.extend_from_slice(&raw[12..17]);
        lzma_stream.extend_from_slice(&actual_size.to_le_bytes());
        lzma_stream.extend_from_slice(&raw[17..]);
        let mut decompressed = Vec::with_capacity(actual_size as usize);
        if lzma_rs::lzma_decompress(&mut Cursor::new(&lzma_stream), &mut decompressed).is_ok() {
            return Some(decompressed);
        }
    }
    None
}

/// Extracts lighting lump + matching per-face `light_offset`s.
/// Prefers `LUMP_LIGHTING` (LDR, matches `vbsp::Bsp.faces` = `LUMP_FACES`),
/// falling back to `LUMP_LIGHTING_HDR` + `LUMP_FACES_HDR` on HDR-only maps.
pub fn extract_lighting_lump(bsp_bytes: &[u8], faces: &[Face]) -> Option<(Vec<u8>, Vec<i32>)> {
    if let Some(ldr) = read_lump_bytes(bsp_bytes, LUMP_LIGHTING) {
        let offsets: Vec<i32> = faces.iter().map(|f| f.light_offset).collect();
        return Some((ldr, offsets));
    }
    if let Some(hdr) = read_lump_bytes(bsp_bytes, LUMP_LIGHTING_HDR) {
        // Read matching light_offsets from LUMP_FACES_HDR if present (56-byte dface_t, light_offset at +20)
        if let Some(hdr_faces) = read_lump_bytes(bsp_bytes, LUMP_FACES_HDR) {
            if hdr_faces.len() == faces.len() * 56 {
                let offsets: Vec<i32> = (0..faces.len())
                    .map(|i| {
                        let off = i * 56 + 20;
                        i32::from_le_bytes(hdr_faces[off..off + 4].try_into().unwrap())
                    })
                    .collect();
                return Some((hdr, offsets));
            }
        }
        let offsets: Vec<i32> = faces.iter().map(|f| f.light_offset).collect();
        return Some((hdr, offsets));
    }
    None
}

/// Converts a Source `ColorRGBExp32` luxel (`r, g, b, exponent`) into sRGB `[u8; 3]`.
#[inline]
fn decode_rgbe_luxel(r: u8, g: u8, b: u8, exp: i8) -> [u8; 3] {
    let scale = 2.0f32.powi(exp as i32) / 255.0;
    let to_srgb = |c: u8| -> u8 {
        // Source Engine standard 2.0x overbright with gentle highlight shoulder
        let lin = (c as f32 * scale * 2.0).max(0.0);
        let mapped = if lin <= 0.85 {
            lin
        } else {
            0.85 + (lin - 0.85) / (1.0 + (lin - 0.85) * 1.1)
        };
        let srgb = mapped.powf(1.0 / 2.2).clamp(0.0, 1.0);
        (srgb * 255.0).round() as u8
    };
    [to_srgb(r), to_srgb(g), to_srgb(b)]
}

/// Packs all face lightmaps into a power-of-two RGBA8 atlas with 1px extruded borders.
pub fn build_lightmap_atlas(bsp_bytes: &[u8], faces: &[Face]) -> Result<LightmapAtlas> {
    let Some((lump, light_offsets)) = extract_lighting_lump(bsp_bytes, faces) else {
        // Fallback neutral white 4x4 lightmap so the shader still works cleanly on fullbright maps
        let img = RgbaImage::from_pixel(4, 4, image::Rgba([235, 235, 235, 255]));
        return Ok(LightmapAtlas {
            width: 4,
            height: 4,
            image: img,
            face_rects: vec![None; faces.len()],
            has_lighting: false,
        });
    };

    // Collect valid face lightmap sizes
    struct FaceLm {
        face_idx: usize,
        w: u32,
        h: u32,
        offset: usize,
    }

    let mut items = Vec::with_capacity(faces.len());
    let mut total_area: u64 = 0;

    for (idx, face) in faces.iter().enumerate() {
        let light_offset = light_offsets[idx];
        if light_offset < 0 || face.styles[0] == 255 {
            continue;
        }
        let w = (face.light_map_texture_size[0] + 1) as i32;
        let h = (face.light_map_texture_size[1] + 1) as i32;
        if w <= 0 || h <= 0 || w > 512 || h > 512 {
            continue;
        }
        let w = w as u32;
        let h = h as u32;
        let offset = light_offset as usize;
        let byte_len = (w as usize) * (h as usize) * 4;
        if offset + byte_len > lump.len() {
            continue;
        }
        total_area += ((w + 2) as u64) * ((h + 2) as u64);
        items.push(FaceLm {
            face_idx: idx,
            w,
            h,
            offset,
        });
    }

    if items.is_empty() {
        let img = RgbaImage::from_pixel(4, 4, image::Rgba([220, 220, 220, 255]));
        return Ok(LightmapAtlas {
            width: 4,
            height: 4,
            image: img,
            face_rects: vec![None; faces.len()],
            has_lighting: false,
        });
    }

    // Sort tallest first for tight shelf packing
    items.sort_by(|a, b| b.h.cmp(&a.h).then_with(|| b.w.cmp(&a.w)));

    // Pick initial power-of-two atlas dimension
    let mut side: u32 = 256;
    while (side as u64) * (side as u64) < (total_area * 13 / 10) && side < 4096 {
        side *= 2;
    }

    // Attempt shelf pack, growing up to 4096 if needed
    let mut face_rects = vec![None; faces.len()];
    let (atlas_w, atlas_h) = loop {
        face_rects.fill(None);
        let mut cursor_x = 0u32;
        let mut cursor_y = 0u32;
        let mut row_h = 0u32;
        let mut fits = true;

        for item in &items {
            let pw = item.w + 2; // 1px border on each side
            let ph = item.h + 2;
            if cursor_x + pw > side {
                cursor_x = 0;
                cursor_y += row_h;
                row_h = 0;
            }
            if cursor_y + ph > side {
                fits = false;
                break;
            }
            face_rects[item.face_idx] = Some(PackedRect {
                x: cursor_x + 1,
                y: cursor_y + 1,
                w: item.w,
                h: item.h,
            });
            cursor_x += pw;
            if ph > row_h {
                row_h = ph;
            }
        }

        if fits || side >= 4096 {
            let used_h = (cursor_y + row_h).next_power_of_two().clamp(64, side);
            break (side, used_h);
        }
        side *= 2;
    };

    // Fill atlas image (neutral gray default for any unlit fallback pixel)
    let mut img = RgbaImage::from_pixel(atlas_w, atlas_h, image::Rgba([180, 180, 180, 255]));

    for item in &items {
        let Some(rect) = face_rects[item.face_idx] else {
            continue;
        };
        let w = item.w;
        let h = item.h;

        for y in 0..h {
            for x in 0..w {
                let p = item.offset + ((y * w + x) as usize) * 4;
                let rgb = decode_rgbe_luxel(lump[p], lump[p + 1], lump[p + 2], lump[p + 3] as i8);
                img.put_pixel(rect.x + x, rect.y + y, image::Rgba([rgb[0], rgb[1], rgb[2], 255]));
            }
        }

        // Extrude 1px border to prevent bilinear texture bleeding across adjacent faces
        for x in 0..w {
            let top = *img.get_pixel(rect.x + x, rect.y);
            let bot = *img.get_pixel(rect.x + x, rect.y + h - 1);
            img.put_pixel(rect.x + x, rect.y - 1, top);
            img.put_pixel(rect.x + x, rect.y + h, bot);
        }
        for y in 0..h {
            let left = *img.get_pixel(rect.x, rect.y + y);
            let right = *img.get_pixel(rect.x + w - 1, rect.y + y);
            img.put_pixel(rect.x - 1, rect.y + y, left);
            img.put_pixel(rect.x + w, rect.y + y, right);
        }
        // Corners
        img.put_pixel(rect.x - 1, rect.y - 1, *img.get_pixel(rect.x, rect.y));
        img.put_pixel(rect.x + w, rect.y - 1, *img.get_pixel(rect.x + w - 1, rect.y));
        img.put_pixel(rect.x - 1, rect.y + h, *img.get_pixel(rect.x, rect.y + h - 1));
        img.put_pixel(rect.x + w, rect.y + h, *img.get_pixel(rect.x + w - 1, rect.y + h - 1));
    }

    Ok(LightmapAtlas {
        width: atlas_w,
        height: atlas_h,
        image: img,
        face_rects,
        has_lighting: true,
    })
}
