param([ValidateSet("web","server")][string]$Part="server")
$ErrorActionPreference="Stop"
Set-Location $PSScriptRoot
if($Part -eq "web") {
  $env:API_TARGET="http://127.0.0.1:8083"
  Set-Location apps/pc
  node node_modules/vite/bin/vite.js --host 0.0.0.0 --port 5173 --strictPort
} else {
  # Load local secrets into the backend process only; never print or expose them to terminal/web.
  foreach($file in @(".env.ai.local", ".env.geo.local")) {
    if(Test-Path $file) {
      Get-Content $file | ForEach-Object {
        if($_ -match '^([A-Z_]+)=(.*)$') {
          [Environment]::SetEnvironmentVariable($matches[1],$matches[2].Trim().Trim('"').Trim("'"),"Process")
        }
      }
    }
  }
  $env:SERVER_PORT="8083"
  java -jar target/westlake-sword-0.0.1-SNAPSHOT.jar
}
