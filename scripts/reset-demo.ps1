<# Wipe demo state and start XCROW fresh. #>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
& (Join-Path $PSScriptRoot 'stop-all.ps1')
Start-Sleep -Milliseconds 500

$files = @(
  (Join-Path $root 'backend\core-go\data\core.json'),
  (Join-Path $root 'backend\ledger-php\data\balances.json'),
  (Join-Path $root 'backend\ledger-php\data\holds.json'),
  (Join-Path $root 'backend\ledger-php\data\idem.json'),
  (Join-Path $root 'backend\ledger-php\data\journal.jsonl'),
  (Join-Path $root 'backend\admin-rails\storage\development.sqlite3'),
  (Join-Path $root 'backend\admin-rails\storage\development.sqlite3-shm'),
  (Join-Path $root 'backend\admin-rails\storage\development.sqlite3-wal')
)
foreach ($f in $files) {
  if (Test-Path $f) { Remove-Item $f -Force; Write-Host "Removed $f" }
}

$railsDir = Join-Path $root 'backend\admin-rails'
$ruby = if (Test-Path 'C:\Ruby34-x64\bin\ruby.exe') { 'C:\Ruby34-x64\bin\ruby.exe' } else { (Get-Command ruby).Source }
Push-Location $railsDir
& $ruby bin\rails db:prepare
Pop-Location

& (Join-Path $PSScriptRoot 'start-all.ps1')
