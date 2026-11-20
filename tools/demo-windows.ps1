param(
  [string]$PostgresBin = 'D:/PostgreSQL/18/bin',
  [string]$RedisBin = 'E:/redis'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$state = Join-Path $env:LOCALAPPDATA 'AICar/gacha-demo'
$data = Join-Path $state 'postgres'
$passwordFile = Join-Path $state 'demo-password'
$redisPidFile = Join-Path $state 'redis.pid'

function Invoke-NativeChecked($Executable, [string[]]$Arguments) {
  & $Executable @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$(Split-Path -Leaf $Executable) exited with $LASTEXITCODE" }
}

New-Item -ItemType Directory -Path $state -Force | Out-Null
if (!(Test-Path -LiteralPath $passwordFile)) {
  $bytes = New-Object byte[] 24
  $random = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $random.GetBytes($bytes) } finally { $random.Dispose() }
  [IO.File]::WriteAllText($passwordFile, [BitConverter]::ToString($bytes).Replace('-', ''))
}
$password = (Get-Content -Raw -LiteralPath $passwordFile).Trim()
if ($password -notmatch '^[0-9A-Fa-f]{48}$') { throw "Invalid demo password file: $passwordFile" }

$pgCtl = Join-Path $PostgresBin 'pg_ctl.exe'
if (!(Test-Path -LiteralPath (Join-Path $data 'PG_VERSION'))) {
  Invoke-NativeChecked (Join-Path $PostgresBin 'initdb.exe') @(
    '-D', $data, '-U', 'gacha_demo', '-A', 'scram-sha-256', "--pwfile=$passwordFile", '--encoding=UTF8', '--locale=C'
  )
}
& $pgCtl -D $data status | Out-Null
if ($LASTEXITCODE -ne 0) {
  Invoke-NativeChecked $pgCtl @('-D', $data, '-l', (Join-Path $state 'postgres.log'), '-o', '-p 55432 -h 127.0.0.1', '-w', 'start')
}

$originalPgPassword = $env:PGPASSWORD
try {
  $env:PGPASSWORD = $password
  $connection = @('-h', '127.0.0.1', '-p', '55432', '-U', 'gacha_demo')
  foreach ($database in 'gacha_demo', 'gacha_demo_test') {
    $exists = Invoke-NativeChecked (Join-Path $PostgresBin 'psql.exe') (
      $connection + @('-X', '-qAt', '-d', 'postgres', '-c', "SELECT 1 FROM pg_database WHERE datname='$database'")
    )
    if ($exists -ne '1') {
      Invoke-NativeChecked (Join-Path $PostgresBin 'createdb.exe') ($connection + @($database))
    }
  }
} finally {
  $env:PGPASSWORD = $originalPgPassword
}

$redisListeners = @(Get-NetTCPConnection -State Listen -LocalPort 56379 -ErrorAction SilentlyContinue)
$redisPid = if (Test-Path -LiteralPath $redisPidFile) { Get-Content -Raw -LiteralPath $redisPidFile }
if ($redisListeners.Count -gt 0) {
  if (!$redisPid -or ($redisListeners | Where-Object {
    $_.LocalAddress -ne '127.0.0.1' -or [string]$_.OwningProcess -ne $redisPid.Trim()
  })) {
    throw 'Port 56379 is occupied by a process outside this demo.'
  }
} else {
  $redis = Start-Process -FilePath (Join-Path $RedisBin 'redis-server.exe') -WorkingDirectory $state `
    -ArgumentList '--bind 127.0.0.1 --port 56379 --save "" --appendonly no' -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $state 'redis.log') -RedirectStandardError (Join-Path $state 'redis-error.log') -PassThru
  $redis.Id | Set-Content -LiteralPath $redisPidFile
}

$redisCli = Join-Path $RedisBin 'redis-cli.exe'
for ($attempt = 0; $attempt -lt 15; $attempt++) {
  $pong = & $redisCli -h 127.0.0.1 -p 56379 PING
  if ($pong -eq 'PONG') { break }
  Start-Sleep -Milliseconds 250
}
if ($pong -ne 'PONG') { throw 'Redis demo is unavailable on port 56379.' }

$originalDatabaseUrl = $env:DATABASE_URL
$originalRedisUrl = $env:REDIS_URL
try {
  $env:DATABASE_URL = 'postgres://gacha_demo:' + $password + '@127.0.0.1:55432/gacha_demo'
  $env:REDIS_URL = 'redis://127.0.0.1:56379/0'
  Invoke-NativeChecked 'node' @((Join-Path $root 'tools/demo.mjs'), 'start-services')
} finally {
  $env:DATABASE_URL = $originalDatabaseUrl
  $env:REDIS_URL = $originalRedisUrl
}
