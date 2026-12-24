<#
  XCROW · start every service of the demo platform.
  Ports: 5173 Vite UI, 8081 Go core, 8082 PHP ledger, 8083 Rails admin, 8084 C++ risk.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Stop-Port([int]$Port) {
  $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  foreach ($c in $conn) {
    Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
  }
  if ($conn) { Start-Sleep -Milliseconds 300 }
}

function Find-Exe([string[]]$candidates, [string]$commandName) {
  foreach ($c in $candidates) { if ($c -and (Test-Path $c)) { return $c } }
  $cmd = Get-Command $commandName -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

$env:XCROW_INTERNAL_KEY   = if ($env:XCROW_INTERNAL_KEY)   { $env:XCROW_INTERNAL_KEY }   else { 'xcrow-dev-internal-key' }
$env:XCROW_JWT_SECRET     = if ($env:XCROW_JWT_SECRET)     { $env:XCROW_JWT_SECRET }     else { 'xcrow-dev-jwt-secret-change-in-production' }
$env:XCROW_ADMIN_EMAIL    = if ($env:XCROW_ADMIN_EMAIL)    { $env:XCROW_ADMIN_EMAIL }    else { 'admin@xcrow.dev' }
$env:XCROW_ALLOWED_ORIGIN = if ($env:XCROW_ALLOWED_ORIGIN) { $env:XCROW_ALLOWED_ORIGIN } else { 'http://localhost:5173' }
$env:XCROW_CORE_URL       = 'http://127.0.0.1:8081'
$env:XCROW_LEDGER_URL     = 'http://127.0.0.1:8082'
$env:XCROW_ADMIN_URL      = 'http://127.0.0.1:8083'
$env:XCROW_RISK_URL       = 'http://127.0.0.1:8084'

$php = Find-Exe @(
  (Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\PHP.PHP.8.4*" -Filter php.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName)
) 'php'
$ruby = Find-Exe @('C:\Ruby34-x64\bin\ruby.exe') 'ruby'
if (-not $php)  { throw 'PHP 8.4 executable not found. Install PHP with bcmath enabled.' }
if (-not $ruby) { throw 'Ruby executable not found. Install Ruby 3.4 + Rails 8.' }

$coreDir  = Join-Path $root 'backend\core-go'
$ledgerDir = Join-Path $root 'backend\ledger-php'
$railsDir = Join-Path $root 'backend\admin-rails'
$riskDir  = Join-Path $root 'backend\risk-engine-cpp'
$frontDir = Join-Path $root 'frontend'

$coreExe = Join-Path $coreDir 'xcrow-core.exe'
if (-not (Test-Path $coreExe)) {
  Push-Location $coreDir; go build -o xcrow-core.exe .; Pop-Location
}
$riskExe = Join-Path $riskDir 'xcrow-risk.exe'
if (-not (Test-Path $riskExe)) {
  throw 'C++ risk engine binary is missing. Compile backend/risk-engine-cpp/main.cpp with MinGW g++ -std=c++17 -static -static-libgcc -static-libstdc++ -lws2_32.'
}

foreach ($p in 8081, 8082, 8083, 8084, 5173) { Stop-Port $p }

$services = @(
  @{ Name = 'PHP ledger';    Port = 8082; Path = $php;     Args = @('-S', '127.0.0.1:8082', 'public/index.php'); Dir = $ledgerDir; Check = '/internal/health'; Key = $true },
  @{ Name = 'C++ risk';      Port = 8084; Path = $riskExe; Args = @();                                          Dir = $riskDir;  Check = '/health'; Key = $false },
  @{ Name = 'Rails admin';   Port = 8083; Path = $ruby;    Args = @('bin\rails', 'server', '-p', '8083', '-b', '127.0.0.1'); Dir = $railsDir; Check = '/up'; Key = $false },
  @{ Name = 'Go core';       Port = 8081; Path = $coreExe; Args = @();                                          Dir = $coreDir;  Check = '/api/health'; Key = $false },
  @{ Name = 'Vite frontend'; Port = 5173; Path = 'npm.cmd';Args = @('run', 'dev', '--', '--host', '127.0.0.1', '--port', '5173'); Dir = $frontDir; Check = '/'; Key = $false }
)

foreach ($s in $services) {
  $launch = @{ FilePath = $s.Path; WorkingDirectory = $s.Dir; WindowStyle = 'Hidden'; PassThru = $true }
  if ($s.Args.Count -gt 0) { $launch.ArgumentList = $s.Args }
  $p = Start-Process @launch
  $ready = $false
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 250
    try {
      $req = @{ Uri = ("http://127.0.0.1:{0}{1}" -f $s.Port, $s.Check); UseBasicParsing = $true; TimeoutSec = 1 }
      if ($s.Key) { $req.Headers = @{ 'X-Internal-Key' = $env:XCROW_INTERNAL_KEY } }
      $r = Invoke-WebRequest @req
      if ($r.StatusCode -eq 200) { $ready = $true; break }
    } catch { # still booting
    }
  }
  Write-Host ("{0,-16} pid={1,-7} :{2} {3}" -f $s.Name, $p.Id, $s.Port, $(if ($ready) { 'READY' } else { 'STARTING' }))
}

Write-Host ''
Write-Host 'XCROW is running at http://localhost:5173'
Write-Host 'Register admin@xcrow.dev to receive the administrator role.'
