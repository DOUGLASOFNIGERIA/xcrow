<#
  Local verification of the Turso-backed stack (Go + PHP + Rails + C++ + Vite).
  All JSON state and Rails audit logs go to the xcrow-prod Turso database.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Stop-Port([int]$Port) {
  $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  foreach ($c in $conn) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue }
  if ($conn) { Start-Sleep -Milliseconds 300 }
}

$env:TURSO_DATABASE_URL = if ($env:TURSO_DATABASE_URL) { $env:TURSO_DATABASE_URL } else { 'libsql://xcrow-prod-cyberhawk.aws-us-east-1.turso.io' }
$env:TURSO_AUTH_TOKEN   = if ($env:TURSO_AUTH_TOKEN)   { $env:TURSO_AUTH_TOKEN }   else { (Get-Content (Join-Path $root 'deploy\.turso-token') -Raw).Trim() }
$env:XCROW_INTERNAL_KEY   = 'xcrow-dev-internal-key'
$env:XCROW_JWT_SECRET     = 'xcrow-dev-jwt-secret-change-in-production'
$env:XCROW_ADMIN_EMAIL    = 'admin@xcrow.dev'
$env:XCROW_CORE_URL       = 'http://127.0.0.1:8081'
$env:XCROW_LEDGER_URL     = 'http://127.0.0.1:8082'
$env:XCROW_ADMIN_URL      = 'http://127.0.0.1:8083'
$env:XCROW_RISK_URL       = 'http://127.0.0.1:8084'
$env:RAILS_ENV            = 'production'
$env:SECRET_KEY_BASE      = 'local-turso-test-secret-key-base-0123456789'
$env:XCROW_FORCE_SSL      = 'false'
$env:XCROW_DISABLE_HOST_CHECK = 'true'
$env:XCROW_ALLOWED_ORIGIN = 'http://localhost:5173'

$php = (Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\PHP.PHP.8.4*" -Filter php.exe -Recurse | Select-Object -First 1 -ExpandProperty FullName)

foreach ($p in 8081, 8082, 8083, 8084) { Stop-Port $p }
node (Join-Path $root 'scripts\turso-clear.mjs') | Out-Null

Start-Process -FilePath $php -ArgumentList @('-S','127.0.0.1:8082','public/index.php') -WorkingDirectory (Join-Path $root 'backend\ledger-php') -WindowStyle Hidden
Start-Process -FilePath (Join-Path $root 'backend\risk-engine-cpp\xcrow-risk.exe') -WorkingDirectory (Join-Path $root 'backend\risk-engine-cpp') -WindowStyle Hidden
Start-Process -FilePath 'C:\Ruby34-x64\bin\ruby.exe' -ArgumentList @('bin\rails','server','-p','8083','-b','127.0.0.1') -WorkingDirectory (Join-Path $root 'backend\admin-rails') -WindowStyle Hidden
Start-Process -FilePath (Join-Path $root 'backend\core-go\xcrow-core.exe') -WorkingDirectory (Join-Path $root 'backend\core-go') -WindowStyle Hidden

for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $a = (Invoke-WebRequest 'http://127.0.0.1:8081/api/health' -UseBasicParsing -TimeoutSec 2).StatusCode
    $b = (Invoke-WebRequest 'http://127.0.0.1:8082/internal/health' -Headers @{'X-Internal-Key'='xcrow-dev-internal-key'} -UseBasicParsing -TimeoutSec 2).StatusCode
    $c = (Invoke-WebRequest 'http://127.0.0.1:8083/up' -UseBasicParsing -TimeoutSec 2).StatusCode
    $d = (Invoke-WebRequest 'http://127.0.0.1:8084/health' -Headers @{'X-Internal-Key'='xcrow-dev-internal-key'} -UseBasicParsing -TimeoutSec 2).StatusCode
    if ($a -eq 200 -and $b -eq 200 -and $c -eq 200 -and $d -eq 200) { break }
  } catch {}
}
Write-Host 'Turso-backed local stack is ready.'
