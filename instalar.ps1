$ErrorActionPreference = "Stop"
Write-Host "Instalando o sistema..." -ForegroundColor Cyan
npm.cmd install
if ($LASTEXITCODE -ne 0) { Write-Host "A instalacao parou. Copie as linhas com npm error para pedir ajuda." -ForegroundColor Red; exit 1 }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { Write-Host "A instalacao parou. Copie as linhas com npm error para pedir ajuda." -ForegroundColor Red; exit 1 }
Write-Host "Pronto! Inicie com: npm.cmd start (http://127.0.0.1:4320)" -ForegroundColor Green
