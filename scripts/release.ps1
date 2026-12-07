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

    $version = "1.0.0"
    $cargoTomlPath = Join-Path $repoRoot "Cargo.toml"
    if (Test-Path $cargoTomlPath) {
        $cargoToml = Get-Content -Path $cargoTomlPath -Raw
        if ($cargoToml -match '(?ms)\[workspace\.package\].*?^version\s*=\s*"([^"]+)"') {
            $version = $Matches[1]
        }
    }

    Write-Host "Packaging JumpLab v$version (win64)..." -ForegroundColor Yellow

    Invoke-CheckedStep "1/6 Building web frontend" {
        npm --prefix web run build
    }

    Invoke-CheckedStep "2/6 Running drone regression checks" {
        npm --prefix web run check:drone
    }

    Invoke-CheckedStep "3/6 Running audio regression checks" {
        npm --prefix web run check:audio
    }

    Invoke-CheckedStep "4/6 Running Rust workspace tests" {
        cargo test --workspace
    }

    Invoke-CheckedStep "5/6 Building release binary (jumplab)" {
        $prevEncoded = $env:CARGO_ENCODED_RUSTFLAGS
        try {
            $remapFlags = @()
            if ($env:USERPROFILE) {
                $remapFlags += "--remap-path-prefix=$($env:USERPROFILE)=/home"
                $remapFlags += "--remap-path-prefix=$($env:USERPROFILE)\.cargo=/cargo"
            }
            $remapFlags += "--remap-path-prefix=$repoRoot=/src"
            $env:CARGO_ENCODED_RUSTFLAGS = ($remapFlags -join [char]0x1f)
            cargo build --release -p syncview-server
        }
        finally {
            $env:CARGO_ENCODED_RUSTFLAGS = $prevEncoded
        }
    }

    Write-Host ""
    Write-Host "==> 6/6 Packaging release archive" -ForegroundColor Cyan

    $exePath = Join-Path $repoRoot "target\release\jumplab.exe"
    $readmePath = Join-Path $repoRoot "README.md"
    $licensePath = Join-Path $repoRoot "LICENSE"
    $changelogPath = Join-Path $repoRoot "CHANGELOG.md"
    $howToRunPath = Join-Path $repoRoot "HOW TO RUN.txt"

    foreach ($required in @($exePath, $readmePath, $licensePath)) {
        if (-not (Test-Path $required)) {
            throw "Required release artifact missing: $required"
        }
    }

    $distDir = Join-Path $repoRoot "dist"
    if (-not (Test-Path $distDir)) {
        New-Item -ItemType Directory -Path $distDir | Out-Null
    }

    $zipName = "jumplab-v$version-win64.zip"
    $zipPath = Join-Path $distDir $zipName
    if (Test-Path $zipPath) {
        Remove-Item -Path $zipPath -Force
    }

    $archiveFiles = @($exePath, $readmePath, $licensePath)
    if (Test-Path $howToRunPath) {
        $archiveFiles += $howToRunPath
    }
    if (Test-Path $changelogPath) {
        $archiveFiles += $changelogPath
    }
    Compress-Archive -Path $archiveFiles -DestinationPath $zipPath -Force

    $zipInfo = Get-Item $zipPath
    $sizeMb = [Math]::Round($zipInfo.Length / 1MB, 2)
    Write-Host ""
    Write-Host "Release package ready: $zipPath ($sizeMb MB)" -ForegroundColor Green
}
finally {
    Pop-Location
}
