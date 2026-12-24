<# Stop all XCROW demo services. #>
$ErrorActionPreference = 'SilentlyContinue'
foreach ($port in 5173, 8081, 8082, 8083, 8084) {
  $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  foreach ($c in $conn) {
    Stop-Process -Id $c.OwningProcess -Force
    Write-Host "Stopped :$port (pid $($c.OwningProcess))"
  }
}
