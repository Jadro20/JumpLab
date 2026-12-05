#!/usr/bin/env pwsh
# Starts both the Rust API server (:47200) and Vite dev server (:5173)
$ErrorActionPreference = "Stop"

Write-Host "Starting TF2 Jump SyncView dev servers..." -ForegroundColor Yellow
$rustJob = Start-Job -ScriptBlock {
    Set-Location $using:PWD
    cargo run -p syncview-server -- --no-open
}

try {
    npm --prefix web run dev
} finally {
    Stop-Job $rustJob -ErrorAction SilentlyContinue
    Remove-Job $rustJob -ErrorAction SilentlyContinue
}
