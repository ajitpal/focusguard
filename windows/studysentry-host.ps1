<#
  StudySentry points-sharing helper (native messaging host).

  Chrome, Edge and Brave start this script themselves when StudySentry needs it.
  It keeps ONE small file, %LOCALAPPDATA%\StudySentry\shared.json, so all three browsers on
  this Windows account show the same points, streak, badges and goal history.

  It only reads and writes that one file. It never opens network connections.
  The file content is signed by the extension (with a key derived from the parent PIN), so the
  extension notices if someone edits the file by hand.

  Messages (JSON, framed with a 4-byte length, as Chrome's native messaging requires):
    {"op":"ping"}                                   -> {"ok":true,"version":"1.5.0"}
    {"op":"get"}                                    -> {"ok":true,"rev":N,"by":"...","blob":"...","sig":"..."}
    {"op":"put","baseRev":N,"by":"...","blob":"...","sig":"..."}
                                                    -> {"ok":true,"rev":N+1}  or  {"ok":false,"conflict":true,...current file...}
#>
$ErrorActionPreference = 'Stop'
$Version = '1.5.0'
$Dir = Join-Path $env:LOCALAPPDATA 'StudySentry'
$File = Join-Path $Dir 'shared.json'
$MaxBlob = 900000

$stdin = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Read-Exact([int]$n) {
  $buf = New-Object byte[] $n
  $got = 0
  while ($got -lt $n) {
    $r = $stdin.Read($buf, $got, $n - $got)
    if ($r -le 0) { return $null }
    $got += $r
  }
  return ,$buf
}

function Send-Reply($obj) {
  $json = $obj | ConvertTo-Json -Compress -Depth 4
  $bytes = $utf8.GetBytes($json)
  $len = [BitConverter]::GetBytes([int]$bytes.Length)
  $stdout.Write($len, 0, 4)
  $stdout.Write($bytes, 0, $bytes.Length)
  $stdout.Flush()
}

function Read-Shared {
  if (-not (Test-Path -LiteralPath $File)) { return @{ rev = 0; by = ''; blob = ''; sig = '' } }
  try {
    $d = [IO.File]::ReadAllText($File, $utf8) | ConvertFrom-Json
    return @{ rev = [int64]$d.rev; by = [string]$d.by; blob = [string]$d.blob; sig = [string]$d.sig }
  } catch {
    # Unreadable file: treat as empty so the extension writes a fresh copy.
    return @{ rev = 0; by = ''; blob = ''; sig = '' }
  }
}

function Write-Shared($data) {
  if (-not (Test-Path -LiteralPath $Dir)) { New-Item -ItemType Directory -Path $Dir -Force | Out-Null }
  $tmp = "$File.tmp"
  [IO.File]::WriteAllText($tmp, ($data | ConvertTo-Json -Compress -Depth 4), $utf8)
  if (Test-Path -LiteralPath $File) { [IO.File]::Replace($tmp, $File, $null) } else { [IO.File]::Move($tmp, $File) }
}

$mutex = New-Object System.Threading.Mutex($false, 'Local\StudySentryShared')
function Lock-Shared {
  try { return $mutex.WaitOne(5000) } catch [System.Threading.AbandonedMutexException] { return $true }
}

while ($true) {
  $lenBytes = Read-Exact 4
  if ($null -eq $lenBytes) { break }
  $len = [BitConverter]::ToInt32($lenBytes, 0)
  if ($len -le 0 -or $len -gt 4MB) { break }
  $body = Read-Exact $len
  if ($null -eq $body) { break }
  try {
    $msg = $utf8.GetString($body) | ConvertFrom-Json
    switch ([string]$msg.op) {
      'ping' { Send-Reply @{ ok = $true; version = $Version } }
      'get' {
        $locked = Lock-Shared
        try { $cur = Read-Shared } finally { if ($locked) { $mutex.ReleaseMutex() } }
        Send-Reply @{ ok = $true; rev = $cur.rev; by = $cur.by; blob = $cur.blob; sig = $cur.sig }
      }
      'put' {
        $blob = [string]$msg.blob
        if ($blob.Length -gt $MaxBlob) { Send-Reply @{ ok = $false; error = 'Data too large' }; break }
        if (-not (Lock-Shared)) { Send-Reply @{ ok = $false; error = 'Shared file busy' }; break }
        try {
          $cur = Read-Shared
          if ([int64]$msg.baseRev -ne $cur.rev) {
            Send-Reply @{ ok = $false; conflict = $true; rev = $cur.rev; by = $cur.by; blob = $cur.blob; sig = $cur.sig }
          } else {
            $next = $cur.rev + 1
            Write-Shared @{ rev = $next; by = ([string]$msg.by).Substring(0, [Math]::Min(40, ([string]$msg.by).Length)); blob = $blob; sig = [string]$msg.sig; at = (Get-Date).ToString('o') }
            Send-Reply @{ ok = $true; rev = $next }
          }
        } finally { $mutex.ReleaseMutex() }
      }
      default { Send-Reply @{ ok = $false; error = 'Unknown op' } }
    }
  } catch {
    Send-Reply @{ ok = $false; error = ('Helper error: ' + $_.Exception.Message) }
  }
}
