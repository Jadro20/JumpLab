use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=../../web/dist");
    println!("cargo:rerun-if-changed=assets/syncview.ico");

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        embed_windows_resources();
    }
}

fn embed_windows_resources() {
    let manifest_dir = match env::var("CARGO_MANIFEST_DIR") {
        Ok(dir) => PathBuf::from(dir),
        Err(_) => return,
    };
    let out_dir = match env::var("OUT_DIR") {
        Ok(dir) => PathBuf::from(dir),
        Err(_) => return,
    };
    let icon_path = manifest_dir.join("assets").join("syncview.ico");
    if !icon_path.is_file() {
        println!(
            "cargo:warning=Windows icon not found at {}; skipping resource embedding",
            icon_path.display()
        );
        return;
    }

    let major: u16 = env::var("CARGO_PKG_VERSION_MAJOR")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    let minor: u16 = env::var("CARGO_PKG_VERSION_MINOR")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    let patch: u16 = env::var("CARGO_PKG_VERSION_PATCH")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    let version_str = env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| format!("{major}.{minor}.{patch}"));

    let escaped_icon = icon_path.to_string_lossy().replace('\\', "\\\\");
    let rc_contents = format!(
        r#"1 ICON "{escaped_icon}"

1 VERSIONINFO
FILEVERSION {major},{minor},{patch},0
PRODUCTVERSION {major},{minor},{patch},0
FILEOS 0x00040004
FILETYPE 0x00000001
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904B0"
    BEGIN
      VALUE "CompanyName", "Jadro"
      VALUE "FileDescription", "TF2 Jump SyncView - Local 3D Viewer"
      VALUE "FileVersion", "{version_str}"
      VALUE "InternalName", "syncview-server"
      VALUE "LegalCopyright", "Copyright (c) 2026 Jadro (MIT)"
      VALUE "OriginalFilename", "syncview-server.exe"
      VALUE "ProductName", "TF2 Jump SyncView"
      VALUE "ProductVersion", "{version_str}"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x0409, 1200
  END
END
"#
    );

    let rc_path = out_dir.join("syncview.rc");
    if let Err(err) = fs::write(&rc_path, rc_contents) {
        println!("cargo:warning=Failed to write {}: {err}", rc_path.display());
        return;
    }

    let target_env = env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if target_env == "gnu" {
        let obj_path = out_dir.join("syncview_res.o");
        match Command::new("windres")
            .arg(&rc_path)
            .arg("-O")
            .arg("coff")
            .arg("-o")
            .arg(&obj_path)
            .status()
        {
            Ok(status) if status.success() => {
                println!("cargo:rustc-link-arg-bins={}", obj_path.display());
            }
            _ => {
                println!("cargo:warning=windres not available; skipping Windows icon embedding");
            }
        }
        return;
    }

    let Some(rc_exe) = find_windows_rc_exe() else {
        println!("cargo:warning=Windows SDK rc.exe not found; skipping Windows icon embedding");
        return;
    };

    let res_path = out_dir.join("syncview.res");
    match Command::new(&rc_exe)
        .arg("/nologo")
        .arg("/fo")
        .arg(&res_path)
        .arg(&rc_path)
        .output()
    {
        Ok(output) if output.status.success() => {
            println!("cargo:rustc-link-arg-bins={}", res_path.display());
        }
        Ok(output) => {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let stdout = String::from_utf8_lossy(&output.stdout);
            println!(
                "cargo:warning=rc.exe failed (code {:?}): {} {}",
                output.status.code(),
                stdout.trim(),
                stderr.trim()
            );
        }
        Err(err) => {
            println!(
                "cargo:warning=Failed to run {}: {err}",
                rc_exe.display()
            );
        }
    }
}

fn find_windows_rc_exe() -> Option<PathBuf> {
    if let Ok(output) = Command::new("rc.exe").arg("/?").output() {
        if output.status.code().is_some() {
            return Some(PathBuf::from("rc.exe"));
        }
    }

    let arch = match env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
        Ok("x86") => "x86",
        Ok("aarch64") => "arm64",
        _ => "x64",
    };

    let mut roots = Vec::new();
    if let Ok(pf86) = env::var("ProgramFiles(x86)") {
        roots.push(PathBuf::from(pf86).join("Windows Kits").join("10").join("bin"));
    }
    if let Ok(pf) = env::var("ProgramFiles") {
        roots.push(PathBuf::from(pf).join("Windows Kits").join("10").join("bin"));
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    for root in roots {
        collect_rc_candidates(&root, arch, &mut candidates);
    }
    candidates.sort();
    candidates.pop()
}

fn collect_rc_candidates(bin_root: &Path, arch: &str, out: &mut Vec<PathBuf>) {
    let direct = bin_root.join(arch).join("rc.exe");
    if direct.is_file() {
        out.push(direct);
    }
    let Ok(entries) = fs::read_dir(bin_root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path().join(arch).join("rc.exe");
        if path.is_file() {
            out.push(path);
        }
    }
}
