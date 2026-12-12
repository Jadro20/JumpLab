#!/usr/bin/env pwsh
# Builds, tests, and packages JumpLab for Windows x64 release.
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

try {
    function Invoke-CheckedStep {
        param(
            [Parameter(Mandatory = $true)][string]$Label,
            [Parameter(Mandatory = $true)][scriptblock]$Command
        )
        Write-Host ""
        Write-Host "==> $Label" -ForegroundColor Cyan
        & $Command
        if ($LASTEXITCODE -ne 0) {
            throw "$Label failed with exit code $LASTEXITCODE"
        }
    }

    $cargoToml = Get-Content -LiteralPath 'Cargo.toml' -Raw
    if ($cargoToml -notmatch '(?ms)\[workspace\.package\].*?^version\s*=\s*"(\d+\.\d+\.\d+)"') {
        throw 'Missing workspace release version'
    }
    $version = $Matches[1]
    foreach ($manifest in @('web/package.json', 'web/package-lock.json')) {
        $manifestVer = node -e "const p=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));const r=p.packages&&p.packages['']?p.packages[''].version:p.version;console.log(p.version+'|'+r);" $manifest
        if ($LASTEXITCODE -ne 0 -or $manifestVer -ne "$version|$version") {
            throw "$manifest must match Cargo.toml version $version (got $manifestVer)"
        }
    }
    $distDir = Join-Path $repoRoot "dist"
    $zipName = "jumplab-v$version-win64.zip"
    $zipPath = Join-Path $distDir $zipName
    if ((Test-Path -LiteralPath $zipPath) -or (Test-Path -LiteralPath "$zipPath.sha256")) {
        throw "Release $version already exists. Move the previous artifacts before repackaging."
    }

    Write-Host "Packaging JumpLab v$version (win64)..." -ForegroundColor Yellow

    Invoke-CheckedStep "1/8 Building web frontend" {
        npm.cmd --prefix web run build
    }
    Invoke-CheckedStep "2/8 Checking settings and run library" {
        npm.cmd --prefix web run check:ui
    }
    Invoke-CheckedStep "3/8 Checking capture readiness, highlights and performance presets" {
        npm.cmd --prefix web run check:release
    }
    Invoke-CheckedStep "4/8 Running drone regression checks" {
        npm.cmd --prefix web run check:drone
    }
    Invoke-CheckedStep "5/8 Running audio regression checks" {
        npm.cmd --prefix web run check:audio
    }
    Invoke-CheckedStep "6/8 Running Rust workspace tests" {
        cargo test --workspace --locked
    }

    Invoke-CheckedStep "7/8 Building release binary (jumplab)" {
        $prevEncoded = $env:CARGO_ENCODED_RUSTFLAGS
        try {
            $remapFlags = @()
            if ($env:USERPROFILE) {
                $remapFlags += "--remap-path-prefix=$($env:USERPROFILE)=/home"
                $remapFlags += "--remap-path-prefix=$($env:USERPROFILE)\.cargo=/cargo"
            }
            $remapFlags += "--remap-path-prefix=$repoRoot=/src"
            $env:CARGO_ENCODED_RUSTFLAGS = ($remapFlags -join [char]0x1f)
            cargo build --locked --release -p syncview-server --target-dir target/win64-package
        }
        finally {
            $env:CARGO_ENCODED_RUSTFLAGS = $prevEncoded
        }
    }

    Write-Host ""
    Write-Host "==> 8/8 Packaging release archive" -ForegroundColor Cyan
    $archiveFiles = @(
        'target/win64-package/release/jumplab.exe', 'README.md', 'LICENSE',
        'HOW TO RUN.txt', 'CHANGELOG.md', 'docs'
    )
    foreach ($required in $archiveFiles + @('docs/viewer-guide.md', 'docs/drone-v4.md')) {
        if (-not (Test-Path -LiteralPath $required)) {
            throw "Required release artifact missing: $required"
        }
    }
    if (-not (Test-Path -LiteralPath $distDir)) {
        New-Item -ItemType Directory -Path $distDir | Out-Null
    }
    Compress-Archive -LiteralPath $archiveFiles -DestinationPath $zipPath
    $hash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $zipName" | Set-Content -LiteralPath "$zipPath.sha256" -Encoding ascii
    Write-Host "SHA256 $hash"
    $zipInfo = Get-Item $zipPath
    $sizeMb = [Math]::Round($zipInfo.Length / 1MB, 2)
    Write-Host ""
    Write-Host "Release package ready: $zipPath ($sizeMb MB)" -ForegroundColor Green
}
finally {
    Pop-Location
}
