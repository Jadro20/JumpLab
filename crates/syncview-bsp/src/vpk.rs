use anyhow::{anyhow, ensure, Context, Result};
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use tracing::debug;

const VPK_SIGNATURE: u32 = 0x55aa_1234;

#[derive(Debug, Clone)]
struct VpkEntry {
    archive_index: u16,
    entry_offset: u32,
    entry_length: u32,
    preload_bytes: Vec<u8>,
}

#[derive(Debug)]
pub struct VpkArchive {
    dir_path: PathBuf,
    base_prefix: String,
    data_offset: u64,
    entries: HashMap<String, VpkEntry>,
}

impl VpkArchive {
    pub fn open(dir_vpk_path: &Path) -> Result<Self> {
        Self::open_with_prefixes(dir_vpk_path, &["materials", "models"])
    }

    pub fn open_with_prefixes(dir_vpk_path: &Path, prefixes: &[&str]) -> Result<Self> {
        let file = File::open(dir_vpk_path)
            .with_context(|| format!("open VPK {}", dir_vpk_path.display()))?;
        let mut r = BufReader::with_capacity(128 * 1024, file);

        let sig = read_u32(&mut r)?;
        ensure!(sig == VPK_SIGNATURE, "invalid VPK signature in {}", dir_vpk_path.display());

        let version = read_u32(&mut r)?;
        let tree_size = read_u32(&mut r)?;

        let header_size: u64 = match version {
            1 => 12,
            2 => {
                let _file_data_section_size = read_u32(&mut r)?;
                let _archive_md5_section_size = read_u32(&mut r)?;
                let _other_md5_section_size = read_u32(&mut r)?;
                let _signature_section_size = read_u32(&mut r)?;
                28
            }
            v => return Err(anyhow!("unsupported VPK version {v}")),
        };

        let mut entries = HashMap::new();

        loop {
            let ext = read_cstring(&mut r)?;
            if ext.is_empty() {
                break;
            }
            loop {
                let path = read_cstring(&mut r)?;
                if path.is_empty() {
                    break;
                }
                loop {
                    let name = read_cstring(&mut r)?;
                    if name.is_empty() {
                        break;
                    }
                    let _crc = read_u32(&mut r)?;
                    let preload_len = read_u16(&mut r)? as usize;
                    let archive_index = read_u16(&mut r)?;
                    let entry_offset = read_u32(&mut r)?;
                    let entry_length = read_u32(&mut r)?;
                    let terminator = read_u16(&mut r)?;
                    ensure!(terminator == 0xffff, "corrupt VPK entry terminator");

                    let mut preload_bytes = vec![0u8; preload_len];
                    if preload_len > 0 {
                        r.read_exact(&mut preload_bytes)?;
                    }

                    // Only index entries matching requested top-level prefixes to keep memory small & fast
                    let matches_prefix = prefixes.iter().any(|pref| {
                        path == *pref
                            || path
                                .strip_prefix(pref)
                                .is_some_and(|rest| rest.starts_with('/') || rest.starts_with('\\'))
                    });
                    if matches_prefix {
                        let full = if path == " " {
                            format!("{name}.{ext}")
                        } else {
                            format!("{path}/{name}.{ext}")
                        }
                        .replace('\\', "/")
                        .to_ascii_lowercase();

                        entries.insert(
                            full,
                            VpkEntry {
                                archive_index,
                                entry_offset,
                                entry_length,
                                preload_bytes,
                            },
                        );
                    }
                }
            }
        }

        let file_name = dir_vpk_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("");
        let base_prefix = file_name
            .strip_suffix("_dir.vpk")
            .unwrap_or(file_name.trim_end_matches(".vpk"))
            .to_string();

        debug!(
            "Indexed {} material entries from {}",
            entries.len(),
            dir_vpk_path.display()
        );

        Ok(Self {
            dir_path: dir_vpk_path.to_path_buf(),
            base_prefix,
            data_offset: header_size + tree_size as u64,
            entries,
        })
    }

    pub fn read_file(&self, normalized_lower_path: &str) -> Result<Option<Vec<u8>>> {
        let Some(entry) = self.entries.get(normalized_lower_path) else {
            return Ok(None);
        };

        let mut out = Vec::with_capacity(entry.preload_bytes.len() + entry.entry_length as usize);
        out.extend_from_slice(&entry.preload_bytes);

        if entry.entry_length > 0 {
            let (target_path, offset) = if entry.archive_index == 0x7fff {
                (self.dir_path.clone(), self.data_offset + entry.entry_offset as u64)
            } else {
                let parent = self.dir_path.parent().unwrap_or_else(|| Path::new("."));
                let chunk_name = format!("{}_{:03}.vpk", self.base_prefix, entry.archive_index);
                (parent.join(chunk_name), entry.entry_offset as u64)
            };

            let mut f = File::open(&target_path)
                .with_context(|| format!("open VPK chunk {}", target_path.display()))?;
            f.seek(SeekFrom::Start(offset))?;
            let start_len = out.len();
            out.resize(start_len + entry.entry_length as usize, 0);
            f.read_exact(&mut out[start_len..])?;
        }

        Ok(Some(out))
    }
}

#[derive(Debug, Default)]
pub struct VpkCollection {
    archives: Vec<VpkArchive>,
}

impl VpkCollection {
    pub fn open_all(paths: &[PathBuf]) -> Self {
        Self::open_all_with_prefixes(paths, &["materials", "models"])
    }

    pub fn open_sounds(paths: &[PathBuf]) -> Self {
        Self::open_all_with_prefixes(paths, &["sound"])
    }

    pub fn open_all_with_prefixes(paths: &[PathBuf], prefixes: &[&str]) -> Self {
        let mut archives = Vec::new();
        for p in paths {
            match VpkArchive::open_with_prefixes(p, prefixes) {
                Ok(a) => archives.push(a),
                Err(e) => debug!("Skipping VPK {}: {e}", p.display()),
            }
        }
        Self { archives }
    }

    pub fn contains_file(&self, path: &str) -> bool {
        let key = path.trim_start_matches('/').replace('\\', "/").to_ascii_lowercase();
        self.archives.iter().any(|a| a.entries.contains_key(&key))
    }

    pub fn read_file(&self, path: &str) -> Option<Vec<u8>> {
        let key = path.trim_start_matches('/').replace('\\', "/").to_ascii_lowercase();
        for archive in &self.archives {
            if let Ok(Some(bytes)) = archive.read_file(&key) {
                return Some(bytes);
            }
        }
        None
    }
}

fn read_u32<R: Read>(r: &mut R) -> Result<u32> {
    let mut b = [0u8; 4];
    r.read_exact(&mut b)?;
    Ok(u32::from_le_bytes(b))
}

fn read_u16<R: Read>(r: &mut R) -> Result<u16> {
    let mut b = [0u8; 2];
    r.read_exact(&mut b)?;
    Ok(u16::from_le_bytes(b))
}

fn read_cstring<R: Read>(r: &mut R) -> Result<String> {
    let mut buf = Vec::new();
    let mut b = [0u8; 1];
    loop {
        r.read_exact(&mut b)?;
        if b[0] == 0 {
            break;
        }
        buf.push(b[0]);
    }
    Ok(String::from_utf8_lossy(&buf).into_owned())
}
