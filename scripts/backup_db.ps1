$ErrorActionPreference = "Stop"

$EnvFile = "D:\DATN\server\.env"
$BackupDir = "D:\DATN_backups"
$LogDir = "D:\DATN\logs"
$LogFile = Join-Path $LogDir "backup.log"
$PgDump = "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"
$KeepCount = 14

New-Item -ItemType Directory -Force -Path $BackupDir, $LogDir | Out-Null

function Write-BackupLog([string]$Message) {
    $line = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $Message`r`n"
    [System.IO.File]::AppendAllText($LogFile, $line, [System.Text.UTF8Encoding]::new($false))
}

function Read-DotEnv([string]$Path) {
    $map = @{}
    if (-not (Test-Path $Path)) {
        throw "Khong tim thay file .env tai $Path"
    }
    foreach ($raw in Get-Content -Path $Path -Encoding UTF8) {
        $line = $raw.Trim()
        if (-not $line -or $line.StartsWith("#")) { continue }
        $idx = $line.IndexOf("=")
        if ($idx -lt 1) { continue }
        $k = $line.Substring(0, $idx).Trim()
        $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
        $map[$k] = $v
    }
    return $map
}

try {
    $cfg = Read-DotEnv $EnvFile
    $dbUser = if ($cfg["DB_USER"]) { $cfg["DB_USER"] } else { "postgres" }
    $dbHost = if ($cfg["DB_HOST"]) { $cfg["DB_HOST"] } else { "localhost" }
    $dbPort = if ($cfg["DB_PORT"]) { $cfg["DB_PORT"] } else { "5432" }
    $dbName = if ($cfg["DB_NAME"]) { $cfg["DB_NAME"] } else { "DATN_TN" }
    $dbPass = $cfg["DB_PASSWORD"]
    if (-not $dbPass) { throw "Thieu DB_PASSWORD trong $EnvFile" }

    $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
    $outFile = Join-Path $BackupDir "${dbName}_${stamp}.dump"
    $tmpFile = "$outFile.tmp"

    Write-BackupLog "Bat dau sao luu DB $dbName -> $outFile"
    $env:PGPASSWORD = $dbPass
    try {
        & $PgDump -U $dbUser -h $dbHost -p $dbPort -d $dbName -Fc -f $tmpFile
        $code = $LASTEXITCODE
    } finally {
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    }

    if ($code -ne 0 -or -not (Test-Path $tmpFile) -or (Get-Item $tmpFile).Length -lt 1024) {
        Remove-Item -Force $tmpFile -ErrorAction SilentlyContinue
        throw "pg_dump that bai (exit=$code)"
    }

    Move-Item -Force $tmpFile $outFile
    $sizeMB = [math]::Round((Get-Item $outFile).Length / 1MB, 2)
    Write-BackupLog "Sao luu thanh cong: $(Split-Path -Leaf $outFile) ($sizeMB MB)"

    # Giu lai toi da $KeepCount ban sao luu moi nhat
    $oldFiles = Get-ChildItem -Path $BackupDir -Filter "${dbName}_*.dump" -File |
        Sort-Object LastWriteTime -Descending |
        Select-Object -Skip $KeepCount
    foreach ($f in $oldFiles) {
        Remove-Item -Force $f.FullName -ErrorAction SilentlyContinue
        Write-BackupLog "Da xoa ban cu: $($f.Name)"
    }
} catch {
    Write-BackupLog "LOI: $_"
    exit 1
}
