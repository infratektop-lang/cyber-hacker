# Starts the CYBER HACKER server and a free Cloudflare quick tunnel, then prints the public link.
# Run via start-online.bat (double-click). Close this window or press Ctrl+C to go offline.
param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$port = 3000
$logDir = Join-Path $root 'database\data'
New-Item -ItemType Directory -Force $logDir | Out-Null

Write-Host ''
Write-Host '  CYBER HACKER :: ONLINE MODE' -ForegroundColor Green
Write-Host '  ---------------------------' -ForegroundColor DarkGreen

if (-not (Test-Path 'node_modules')) {
  Write-Host '  Installing dependencies (first run)...' -ForegroundColor Yellow
  npm install --omit=dev | Out-Null
}

# cloudflared location (PATH, or default install folders)
$cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cf) {
  $cf = @("${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe", "$env:ProgramFiles\cloudflared\cloudflared.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $cf) {
  Write-Host '  cloudflared not found. Install it with:  winget install Cloudflare.cloudflared' -ForegroundColor Red
  exit 1
}

$procs = @()
try {
  # 1) game server (skip if already running)
  $listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if ($listening) {
    Write-Host "  Game server already running on port $port." -ForegroundColor DarkGray
  } else {
    Write-Host '  Starting game server...' -ForegroundColor Cyan
    $procs += Start-Process node -ArgumentList 'backend/server.js' -NoNewWindow -PassThru `
      -RedirectStandardOutput (Join-Path $logDir 'server.log') -RedirectStandardError (Join-Path $logDir 'server-error.log')
    for ($i = 0; $i -lt 30 -and -not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }
  }

  # 2) Cloudflare quick tunnel
  Write-Host '  Opening Cloudflare tunnel...' -ForegroundColor Cyan
  $tlog = Join-Path $logDir 'tunnel.log'
  Remove-Item $tlog -ErrorAction SilentlyContinue
  $tunnel = Start-Process $cf -ArgumentList "tunnel --no-autoupdate --url http://localhost:$port" -NoNewWindow -PassThru `
    -RedirectStandardError $tlog -RedirectStandardOutput (Join-Path $logDir 'tunnel-out.log')
  $procs += $tunnel

  $url = $null
  for ($i = 0; $i -lt 60 -and -not $url; $i++) {
    Start-Sleep -Seconds 1
    $text = Get-Content $tlog -Raw -ErrorAction SilentlyContinue
    if ($text -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $url = $Matches[0] }
  }
  if (-not $url) { throw "Tunnel did not start. See $tlog" }

  try { Set-Clipboard -Value $url } catch { }
  Write-Host ''
  Write-Host '  ================================================================' -ForegroundColor Green
  Write-Host "   PUBLIC LINK:  $url" -ForegroundColor White
  Write-Host '   (copied to clipboard - share it, works on phones too)' -ForegroundColor DarkGray
  Write-Host '  ================================================================' -ForegroundColor Green
  Write-Host ''
  Write-Host '  The link changes every time you restart this script.' -ForegroundColor Yellow
  Write-Host '  Keep this window open. Close it or press Ctrl+C to go offline.' -ForegroundColor Yellow
  if (-not $NoBrowser) { Start-Process $url }

  Wait-Process -Id $tunnel.Id
} finally {
  foreach ($p in $procs) { if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }
  Write-Host '  Offline.' -ForegroundColor DarkGray
}
