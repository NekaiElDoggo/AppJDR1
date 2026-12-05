$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# Vérifie que allowedHosts est configuré dans vite.config.ts pour ngrok
$viteConfig = Get-Content (Join-Path $root "client\vite.config.ts") -Raw
if ($viteConfig -notmatch "allowedHosts") {
    Write-Warning "allowedHosts absent de client\vite.config.ts — ngrok risque d'être bloqué par Vite."
}

$serverProc = $null
$clientProc = $null
$ngrokProc  = $null

try {
    Write-Host "Démarrage du serveur (port 3001)..." -ForegroundColor Cyan
    $serverProc = Start-Process -FilePath "cmd.exe" -ArgumentList "/c npm run dev" -WorkingDirectory (Join-Path $root "server") -PassThru -NoNewWindow

    Write-Host "Démarrage du client Vite (port 5173)..." -ForegroundColor Cyan
    $clientProc = Start-Process -FilePath "cmd.exe" -ArgumentList "/c npm run dev" -WorkingDirectory (Join-Path $root "client") -PassThru -NoNewWindow

    Write-Host "Démarrage de ngrok (port 5173)..." -ForegroundColor Cyan
    $ngrokProc = Start-Process -FilePath "ngrok" -ArgumentList "http 5173" -PassThru -NoNewWindow

    Write-Host "`nTout est lancé. Fermez cette fenêtre ou appuyez sur Ctrl+C pour tout arrêter." -ForegroundColor Green
    Wait-Process -Id $serverProc.Id, $clientProc.Id, $ngrokProc.Id
}
finally {
    Write-Host "`nArrêt des processus..." -ForegroundColor Yellow
    foreach ($p in @($ngrokProc, $clientProc, $serverProc)) {
        if ($p -and -not $p.HasExited) {
            taskkill /PID $p.Id /T /F 2>$null | Out-Null
        }
    }
}
