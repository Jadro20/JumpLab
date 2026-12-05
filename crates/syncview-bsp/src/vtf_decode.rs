//! Complete pure-Rust Valve Texture Format (VTF v7.0–v7.5) decoder supporting
//! all common TF2 / Source image formats including DXT1, DXT1_ONEBITALPHA, DXT3,
//! DXT5, RGBA8888, BGRA8888, BGRX8888, RGB888, BGR888, ABGR8888, ARGB8888,
//! RGB565, BGR565, BGRA4444, BGRA5551, I8, IA88, and A8.

const VTF_SIGNATURE: &[u8; 4] = b"VTF\0";
const TEXTUREFLAGS_ENVMAP: u32 = 0x4000;

const FMT_RGBA8888: i32 = 0;
const FMT_ABGR8888: i32 = 1;
const FMT_RGB888: i32 = 2;
const FMT_BGR888: i32 = 3;
const FMT_RGB565: i32 = 4;
const FMT_I8: i32 = 5;
const FMT_IA88: i32 = 6;
const FMT_A8: i32 = 8;
const FMT_RGB888_BLUESCREEN: i32 = 9;
const FMT_BGR888_BLUESCREEN: i32 = 10;
const FMT_ARGB8888: i32 = 11;
const FMT_BGRA8888: i32 = 12;
const FMT_DXT1: i32 = 13;
const FMT_DXT3: i32 = 14;
const FMT_DXT5: i32 = 15;
const FMT_BGRX8888: i32 = 16;
const FMT_BGR565: i32 = 17;
const FMT_BGRA4444: i32 = 19;
const FMT_DXT1_ONEBITALPHA: i32 = 20;
const FMT_BGRA5551: i32 = 21;

fn format_byte_size(fmt: i32, w: u32, h: u32) -> Option<usize> {
    let w = w.max(1) as usize;
    let h = h.max(1) as usize;
    match fmt {
        FMT_DXT1 | FMT_DXT1_ONEBITALPHA => Some(w.div_ceil(4) * h.div_ceil(4) * 8),
        FMT_DXT3 | FMT_DXT5 => Some(w.div_ceil(4) * h.div_ceil(4) * 16),
        FMT_RGBA8888 | FMT_ABGR8888 | FMT_ARGB8888 | FMT_BGRA8888 | FMT_BGRX8888 => {
            Some(w * h * 4)
        }
        FMT_RGB888 | FMT_BGR888 | FMT_RGB888_BLUESCREEN | FMT_BGR888_BLUESCREEN => {
            Some(w * h * 3)
        }
        FMT_RGB565 | FMT_BGR565 | FMT_IA88 | FMT_BGRA4444 | FMT_BGRA5551 => Some(w * h * 2),
        FMT_I8 | FMT_A8 => Some(w * h),
        _ => None,
    }
}

fn read_u16_le(b: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([b[off], b[off + 1]])
}

fn read_u32_le(b: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}

fn read_i32_le(b: &[u8], off: usize) -> i32 {
    i32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}

/// Decodes a VTF buffer into `(width, height, rgba8)` selecting the highest mip <= `max_dim`.
pub fn decode_vtf(bytes: &[u8], max_dim: u32) -> Option<(u32, u32, Vec<u8>)> {
    decode_face(bytes, max_dim, 0)
}

pub fn decode_face(bytes: &[u8], max_dim: u32, face: usize) -> Option<(u32, u32, Vec<u8>)> {
    if bytes.len() < 63 || &bytes[0..4] != VTF_SIGNATURE {
        return None;
    }

    let ver_major = read_u32_le(bytes, 4);
    let ver_minor = read_u32_le(bytes, 8);
    let header_size = read_u32_le(bytes, 12) as usize;
    let width = read_u16_le(bytes, 16) as u32;
    let height = read_u16_le(bytes, 18) as u32;
    let flags = read_u32_le(bytes, 20);
    let frames = (read_u16_le(bytes, 24) as usize).max(1);
    let highres_fmt = read_i32_le(bytes, 52);
    let mipmap_count = (bytes[56] as u32).max(1);
    let lowres_fmt = read_i32_le(bytes, 57);
    let lowres_w = bytes[61] as u32;
    let lowres_h = bytes[62] as u32;

    if width == 0 || height == 0 || width > 16384 || height > 16384 {
        return None;
    }

    let depth = if (ver_major > 7 || (ver_major == 7 && ver_minor >= 2)) && bytes.len() >= 65 {
        (read_u16_le(bytes, 63) as u32).max(1)
    } else {
        1
    };

    let faces: usize = if (flags & TEXTUREFLAGS_ENVMAP) != 0 {
        if ver_minor < 5 && read_u16_le(bytes, 26) != u16::MAX { 7 } else { 6 }
    } else {
        1
    };

    if face >= faces { return None; }
    // Locate highres image data offset
    let mut highres_offset: Option<usize> = None;
    if (ver_major > 7 || (ver_major == 7 && ver_minor >= 3)) && bytes.len() >= 80 {
        let num_resources = read_u32_le(bytes, 68) as usize;
        let mut r_off = 80;
        for _ in 0..num_resources {
            if r_off + 8 > bytes.len() {
                break;
            }
            let tag = &bytes[r_off..r_off + 3];
            let r_data = read_u32_le(bytes, r_off + 4) as usize;
            if tag == [0x30, 0x00, 0x00] {
                highres_offset = Some(r_data);
                break;
            }
            r_off += 8;
        }
    }

    let data_start = match highres_offset {
        Some(off) => off,
        None => {
            let lowres_bytes = if lowres_fmt >= 0 && lowres_w > 0 && lowres_h > 0 {
                format_byte_size(lowres_fmt, lowres_w, lowres_h).unwrap_or(0)
            } else {
                0
            };
            header_size + lowres_bytes
        }
    };

    if data_start >= bytes.len() {
        return None;
    }

    // Choose the highest-resolution mip whose dimensions fit within `max_dim`
    let mut target_mip: u32 = 0;
    while target_mip + 1 < mipmap_count {
        let mw = (width >> target_mip).max(1);
        let mh = (height >> target_mip).max(1);
        if mw <= max_dim && mh <= max_dim {
            break;
        }
        target_mip += 1;
    }

    // Mipmaps are laid out from smallest (mipmap_count - 1) to largest (0)
    let mut mip_offset = data_start;
    for m in ((target_mip + 1)..mipmap_count).rev() {
        let mw = (width >> m).max(1);
        let mh = (height >> m).max(1);
        let md = (depth >> m).max(1) as usize;
        let slice_sz = format_byte_size(highres_fmt, mw, mh)?;
        mip_offset = mip_offset.checked_add(slice_sz * frames * faces * md)?;
    }

    let out_w = (width >> target_mip).max(1);
    let out_h = (height >> target_mip).max(1);
    let slice_sz = format_byte_size(highres_fmt, out_w, out_h)?;
    mip_offset = mip_offset.checked_add(face * slice_sz * (depth >> target_mip).max(1) as usize)?;

    // Fallback: if mip offset calculation overshot (e.g. 7-face envmap or unusual mip count),
    // try grabbing the trailing mip0 directly from end of file.
    let (final_w, final_h, slice) = if mip_offset + slice_sz <= bytes.len() {
        (out_w, out_h, &bytes[mip_offset..mip_offset + slice_sz])
    } else if face != 0 {
        return None;
    } else {
        let m0_sz = format_byte_size(highres_fmt, width, height)?;
        if m0_sz <= bytes.len() {
            (width, height, &bytes[bytes.len() - m0_sz..])
        } else {
            return None;
        }
    };

    let rgba = decode_pixels(highres_fmt, final_w, final_h, slice)?;
    Some((final_w, final_h, rgba))
}

fn decode_pixels(fmt: i32, w: u32, h: u32, data: &[u8]) -> Option<Vec<u8>> {
    let pixel_count = (w as usize) * (h as usize);
    let mut out = vec![0u8; pixel_count * 4];

    match fmt {
        FMT_DXT1 => decode_bc1(data, w as usize, h as usize, false, &mut out),
        FMT_DXT1_ONEBITALPHA => decode_bc1(data, w as usize, h as usize, true, &mut out),
        FMT_DXT3 => decode_bc2(data, w as usize, h as usize, &mut out),
        FMT_DXT5 => decode_bc3(data, w as usize, h as usize, &mut out),
        FMT_RGBA8888 => out.copy_from_slice(&data[..pixel_count * 4]),
        FMT_BGRA8888 => {
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(4)) {
                dst[0] = src[2];
                dst[1] = src[1];
                dst[2] = src[0];
                dst[3] = src[3];
            }
        }
        FMT_BGRX8888 => {
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(4)) {
                dst[0] = src[2];
                dst[1] = src[1];
                dst[2] = src[0];
                dst[3] = 255;
            }
        }
        FMT_ABGR8888 => {
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(4)) {
                dst[0] = src[3];
                dst[1] = src[2];
                dst[2] = src[1];
                dst[3] = src[0];
            }
        }
        FMT_ARGB8888 => {
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(4)) {
                dst[0] = src[1];
                dst[1] = src[2];
                dst[2] = src[3];
                dst[3] = src[0];
            }
        }
        FMT_RGB888 | FMT_RGB888_BLUESCREEN => {
            let bluescreen = fmt == FMT_RGB888_BLUESCREEN;
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(3)) {
                dst[0] = src[0];
                dst[1] = src[1];
                dst[2] = src[2];
                dst[3] = if bluescreen && src[0] == 0 && src[1] == 0 && src[2] == 255 {
                    0
                } else {
                    255
                };
            }
        }
        FMT_BGR888 | FMT_BGR888_BLUESCREEN => {
            let bluescreen = fmt == FMT_BGR888_BLUESCREEN;
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(3)) {
                dst[0] = src[2];
                dst[1] = src[1];
                dst[2] = src[0];
                dst[3] = if bluescreen && src[2] == 0 && src[1] == 0 && src[0] == 255 {
                    0
                } else {
                    255
                };
            }
        }
        FMT_RGB565 => {
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(2)) {
                let c = u16::from_le_bytes([src[0], src[1]]);
                let [r, g, b] = rgb565_to_rgb8(c);
                dst[0] = r;
                dst[1] = g;
                dst[2] = b;
                dst[3] = 255;
            }
        }
        FMT_BGR565 => {
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(2)) {
                let c = u16::from_le_bytes([src[0], src[1]]);
                let [b, g, r] = rgb565_to_rgb8(c);
                dst[0] = r;
                dst[1] = g;
                dst[2] = b;
                dst[3] = 255;
            }
        }
        FMT_BGRA4444 => {
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(2)) {
                let v = u16::from_le_bytes([src[0], src[1]]);
                dst[2] = (((v) & 0xF) * 17) as u8;
                dst[1] = (((v >> 4) & 0xF) * 17) as u8;
                dst[0] = (((v >> 8) & 0xF) * 17) as u8;
                dst[3] = (((v >> 12) & 0xF) * 17) as u8;
            }
        }
        FMT_BGRA5551 => {
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(2)) {
                let v = u16::from_le_bytes([src[0], src[1]]);
                let b = (v & 0x1F) as u8;
                let g = ((v >> 5) & 0x1F) as u8;
                let r = ((v >> 10) & 0x1F) as u8;
                dst[0] = (r << 3) | (r >> 2);
                dst[1] = (g << 3) | (g >> 2);
                dst[2] = (b << 3) | (b >> 2);
                dst[3] = if (v & 0x8000) != 0 { 255 } else { 0 };
            }
        }
        FMT_I8 => {
            for (dst, &v) in out.chunks_exact_mut(4).zip(data.iter()) {
                dst[0] = v;
                dst[1] = v;
                dst[2] = v;
                dst[3] = 255;
            }
        }
        FMT_IA88 => {
            for (dst, src) in out.chunks_exact_mut(4).zip(data.chunks_exact(2)) {
                dst[0] = src[0];
                dst[1] = src[0];
                dst[2] = src[0];
                dst[3] = src[1];
            }
        }
        FMT_A8 => {
            for (dst, &a) in out.chunks_exact_mut(4).zip(data.iter()) {
                dst[0] = 255;
                dst[1] = 255;
                dst[2] = 255;
                dst[3] = a;
            }
        }
        _ => return None,
    }

    Some(out)
}

#[inline]
fn rgb565_to_rgb8(c: u16) -> [u8; 3] {
    let r = ((c >> 11) & 0x1F) as u8;
    let g = ((c >> 5) & 0x3F) as u8;
    let b = (c & 0x1F) as u8;
    [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)]
}

fn decode_bc1_color_palette(c0: u16, c1: u16, allow_punchthrough: bool) -> [[u8; 4]; 4] {
    let rgb0 = rgb565_to_rgb8(c0);
    let rgb1 = rgb565_to_rgb8(c1);
    let mut pal = [[0u8; 4]; 4];
    pal[0] = [rgb0[0], rgb0[1], rgb0[2], 255];
    pal[1] = [rgb1[0], rgb1[1], rgb1[2], 255];

    if c0 > c1 || !allow_punchthrough {
        pal[2] = [
            ((2 * rgb0[0] as u16 + rgb1[0] as u16 + 1) / 3) as u8,
            ((2 * rgb0[1] as u16 + rgb1[1] as u16 + 1) / 3) as u8,
            ((2 * rgb0[2] as u16 + rgb1[2] as u16 + 1) / 3) as u8,
            255,
        ];
        pal[3] = [
            ((rgb0[0] as u16 + 2 * rgb1[0] as u16 + 1) / 3) as u8,
            ((rgb0[1] as u16 + 2 * rgb1[1] as u16 + 1) / 3) as u8,
            ((rgb0[2] as u16 + 2 * rgb1[2] as u16 + 1) / 3) as u8,
            255,
        ];
    } else {
        pal[2] = [
            ((rgb0[0] as u16 + rgb1[0] as u16) / 2) as u8,
            ((rgb0[1] as u16 + rgb1[1] as u16) / 2) as u8,
            ((rgb0[2] as u16 + rgb1[2] as u16) / 2) as u8,
            255,
        ];
        pal[3] = [0, 0, 0, 0];
    }
    pal
}

fn decode_bc1(data: &[u8], w: usize, h: usize, one_bit_alpha: bool, out: &mut [u8]) {
    let bx_count = w.div_ceil(4);
    let by_count = h.div_ceil(4);
    let mut bi = 0;

    for by in 0..by_count {
        for bx in 0..bx_count {
            let blk = &data[bi..bi + 8];
            bi += 8;
            let c0 = u16::from_le_bytes([blk[0], blk[1]]);
            let c1 = u16::from_le_bytes([blk[2], blk[3]]);
            let bits = u32::from_le_bytes([blk[4], blk[5], blk[6], blk[7]]);
            let pal = decode_bc1_color_palette(c0, c1, one_bit_alpha || c0 <= c1);

            for py in 0..4 {
                let y = by * 4 + py;
                if y >= h {
                    continue;
                }
                for px in 0..4 {
                    let x = bx * 4 + px;
                    if x >= w {
                        continue;
                    }
                    let idx = ((bits >> (2 * (py * 4 + px))) & 3) as usize;
                    let dst = (y * w + x) * 4;
                    out[dst..dst + 4].copy_from_slice(&pal[idx]);
                }
            }
        }
    }
}

fn decode_bc2(data: &[u8], w: usize, h: usize, out: &mut [u8]) {
    let bx_count = w.div_ceil(4);
    let by_count = h.div_ceil(4);
    let mut bi = 0;

    for by in 0..by_count {
        for bx in 0..bx_count {
            let blk = &data[bi..bi + 16];
            bi += 16;
            let alpha_bits = u64::from_le_bytes(blk[0..8].try_into().unwrap());
            let c0 = u16::from_le_bytes([blk[8], blk[9]]);
            let c1 = u16::from_le_bytes([blk[10], blk[11]]);
            let bits = u32::from_le_bytes([blk[12], blk[13], blk[14], blk[15]]);
            let pal = decode_bc1_color_palette(c0, c1, false);

            for py in 0..4 {
                let y = by * 4 + py;
                if y >= h {
                    continue;
                }
                for px in 0..4 {
                    let x = bx * 4 + px;
                    if x >= w {
                        continue;
                    }
                    let pi = py * 4 + px;
                    let idx = ((bits >> (2 * pi)) & 3) as usize;
                    let a4 = ((alpha_bits >> (4 * pi)) & 0xF) as u8;
                    let dst = (y * w + x) * 4;
                    out[dst] = pal[idx][0];
                    out[dst + 1] = pal[idx][1];
                    out[dst + 2] = pal[idx][2];
                    out[dst + 3] = a4 * 17;
                }
            }
        }
    }
}

fn decode_bc3(data: &[u8], w: usize, h: usize, out: &mut [u8]) {
    let bx_count = w.div_ceil(4);
    let by_count = h.div_ceil(4);
    let mut bi = 0;

    for by in 0..by_count {
        for bx in 0..bx_count {
            let blk = &data[bi..bi + 16];
            bi += 16;

            let a0 = blk[0] as u16;
            let a1 = blk[1] as u16;
            let mut apal = [0u8; 8];
            apal[0] = a0 as u8;
            apal[1] = a1 as u8;
            if a0 > a1 {
                for i in 1..7 {
                    apal[i + 1] = (((7 - i as u16) * a0 + (i as u16) * a1 + 3) / 7) as u8;
                }
            } else {
                for i in 1..5 {
                    apal[i + 1] = (((5 - i as u16) * a0 + (i as u16) * a1 + 2) / 5) as u8;
                }
                apal[6] = 0;
                apal[7] = 255;
            }
            let mut abits: u64 = 0;
            for i in 0..6 {
                abits |= (blk[2 + i] as u64) << (8 * i);
            }

            let c0 = u16::from_le_bytes([blk[8], blk[9]]);
            let c1 = u16::from_le_bytes([blk[10], blk[11]]);
            let bits = u32::from_le_bytes([blk[12], blk[13], blk[14], blk[15]]);
            let pal = decode_bc1_color_palette(c0, c1, false);

            for py in 0..4 {
                let y = by * 4 + py;
                if y >= h {
                    continue;
                }
                for px in 0..4 {
                    let x = bx * 4 + px;
                    if x >= w {
                        continue;
                    }
                    let pi = py * 4 + px;
                    let idx = ((bits >> (2 * pi)) & 3) as usize;
                    let aidx = ((abits >> (3 * pi)) & 7) as usize;
                    let dst = (y * w + x) * 4;
                    out[dst] = pal[idx][0];
                    out[dst + 1] = pal[idx][1];
                    out[dst + 2] = pal[idx][2];
                    out[dst + 3] = apal[aidx];
                }
            }
        }
    }
}
