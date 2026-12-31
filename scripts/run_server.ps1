$ErrorActionPreference = "Continue"
$env:NODE_ENV = "production"

$RootDir = "D:\DATN"
$ServerDir = Join-Path $RootDir "server"
$LogDir = Join-Path $RootDir "logs"
$NodeExe = "C:\Program Files\nodejs\node.exe"
$OutLog = Join-Path $LogDir "server.log"
$ErrLog = Join-Path $LogDir "server.err.log"
$MaxLogBytes = 10 * 1024 * 1024

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Write-WatchdogLog([string]$Message) {
    $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] [watchdog] $Message`r`n"
    [System.IO.File]::AppendAllText($OutLog, $line, [System.Text.UTF8Encoding]::new($false))
}

function Rotate-LogIfLarge([string]$Path) {
    if ((Test-Path $Path) -and ((Get-Item $Path).Length -ge $MaxLogBytes)) {
        $prev = "$Path.prev"
        if (Test-Path $prev) { Remove-Item -Force $prev -ErrorAction SilentlyContinue }
        Move-Item -Force $Path $prev -ErrorAction SilentlyContinue
    }
}

function Wait-ForPostgres([int]$TimeoutSec = 60) {
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            $client = New-Object System.Net.Sockets.TcpClient
            $iar = $client.BeginConnect("127.0.0.1", 5432, $null, $null)
            $connected = $iar.AsyncWaitHandle.WaitOne(1000, $false)
            if ($connected -and $client.Connected) {
                $client.EndConnect($iar)
                $client.Close()
                return $true
            }
            $client.Close()
        } catch {}
        Start-Sleep -Seconds 2
    }
    return $false
}

Set-Location $ServerDir
Write-WatchdogLog "Starting WebGIS Thai Nguyen production watchdog (PID=$PID)..."

if (Wait-ForPostgres -TimeoutSec 60) {
    Write-WatchdogLog "PostgreSQL (127.0.0.1:5432) is reachable."
} else {
    Write-WatchdogLog "WARNING: PostgreSQL did not respond within 60s; starting Node anyway."
}

while ($true) {
    Rotate-LogIfLarge $OutLog
    Rotate-LogIfLarge $ErrLog
    Write-WatchdogLog "Launching node server.js (port 3001)..."

    & cmd.exe /d /c "`"$NodeExe`" server.js >> `"$OutLog`" 2>> `"$ErrLog`""
    $exitCode = $LASTEXITCODE

    Write-WatchdogLog "node server.js exited with code $exitCode. Restarting in 5s..."
    Start-Sleep -Seconds 5
}
