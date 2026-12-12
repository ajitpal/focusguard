<#
  StudySentry - install the points-sharing helper for Chrome, Edge and Brave (Windows 10/11)

  Run it ONCE while signed in to your child's Windows account (the helper is per Windows user),
  in a normal PowerShell window (no admin needed), from this "windows" folder:

    Set-ExecutionPolicy -Scope Process Bypass
    .\install-sync.ps1                       # finds StudySentry in Chrome, Edge and Brave and sets up sharing
    .\install-sync.ps1 -ExtensionIds abc...,def...   # if it can't find the extension, give the ID(s) shown in
                                             # StudySentry's Parent settings ("Share points across browsers")
    .\install-sync.ps1 -Test                 # check that the helper answers
    .\install-sync.ps1 -Uninstall            # remove the helper (the shared file is kept unless -RemoveData)

  What it does:
    * Copies studysentry-host.ps1 / .bat to %LOCALAPPDATA%\StudySentry\host
    * Writes the helper description (com.studysentry.shared.json) allowing only StudySentry's extension ID(s)
    * Registers it for Chrome, Edge and Brave under HKCU\Software\...\NativeMessagingHosts
  Afterwards reload StudySentry (or restart the browsers) and press "Sync now" in Parent settings.
  Use the same parent PIN in every browser.
#>
param(
  [string[]]$ExtensionIds = @(),
  [switch]$Uninstall,
  [switch]$RemoveData,
  [switch]$Test
)

$ErrorActionPreference = 'Stop'
$HostName = 'com.studysentry.shared'
$Base = Join-Path $env:LOCALAPPDATA 'StudySentry'
$HostDir = Join-Path $Base 'host'
$ManifestPath = Join-Path $HostDir "$HostName.json"
$RegKeys = @(
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName",
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName",
  "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\$HostName"
)
$Profiles = @(
  @{ Name = 'Chrome'; Dir = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data' },
  @{ Name = 'Edge';   Dir = Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data' },
  @{ Name = 'Brave';  Dir = Join-Path $env:LOCALAPPDATA 'BraveSoftware\Brave-Browser\User Data' }
)

function Parse-Json([string]$text) {
  # Browser preference files can have keys that differ only in case, which ConvertFrom-Json
  # in Windows PowerShell 5.1 refuses, so use the .NET serializer there.
  if ($PSVersionTable.PSVersion.Major -ge 6) { return $text | ConvertFrom-Json -AsHashtable }
  Add-Type -AssemblyName System.Web.Extensions
  $js = New-Object System.Web.Script.Serialization.JavaScriptSerializer
  $js.MaxJsonLength = [int]::MaxValue
  return $js.DeserializeObject($text)
}

function Find-ExtensionIds {
  $found = @{}
  foreach ($b in $Profiles) {
    if (-not (Test-Path -LiteralPath $b.Dir)) { continue }
    $dirs = Get-ChildItem -LiteralPath $b.Dir -Directory -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -eq 'Default' -or $_.Name -like 'Profile *' }
    foreach ($p in $dirs) {
      foreach ($f in @('Secure Preferences', 'Preferences')) {
        $pf = Join-Path $p.FullName $f
        if (-not (Test-Path -LiteralPath $pf)) { continue }
        try { $prefs = Parse-Json ([IO.File]::ReadAllText($pf)) } catch { continue }
        if (-not $prefs -or -not $prefs.ContainsKey('extensions')) { continue }
        $ext = $prefs['extensions']
        if (-not $ext -or -not $ext.ContainsKey('settings')) { continue }
        foreach ($id in @($ext['settings'].Keys)) {
          $s = $ext['settings'][$id]
          if (-not ($s -is [System.Collections.IDictionary]) -or -not $s.ContainsKey('path')) { continue }
          $path = [string]$s['path']
          if (-not [IO.Path]::IsPathRooted($path)) { $path = Join-Path (Join-Path $p.FullName 'Extensions') $path }
          $mf = Join-Path $path 'manifest.json'
          if (-not (Test-Path -LiteralPath $mf)) { continue }
          try { $m = [IO.File]::ReadAllText($mf) | ConvertFrom-Json } catch { continue }
          if ([string]$m.name -like '*StudySentry*' -or [string]$m.short_name -eq 'StudySentry') {
            if (-not $found.ContainsKey($id)) { $found[$id] = @() }
            $found[$id] += "$($b.Name) ($($p.Name))"
          }
        }
      }
    }
  }
  return $found
}

function Invoke-HostTest {
  $bat = Join-Path $HostDir 'studysentry-host.bat'
  if (-not (Test-Path -LiteralPath $bat)) { Write-Host 'The helper is not installed yet.' -ForegroundColor Red; return $false }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $env:ComSpec
  $psi.Arguments = "/d /c `"`"$bat`"`""
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.CreateNoWindow = $true
  $proc = [System.Diagnostics.Process]::Start($psi)
  $req = [Text.Encoding]::UTF8.GetBytes('{"op":"ping"}')
  $in = $proc.StandardInput.BaseStream
  $in.Write([BitConverter]::GetBytes([int]$req.Length), 0, 4)
  $in.Write($req, 0, $req.Length)
  $in.Flush()
  $in.Close()
  $out = $proc.StandardOutput.BaseStream
  $lenBuf = New-Object byte[] 4
  $got = 0
  while ($got -lt 4) { $r = $out.Read($lenBuf, $got, 4 - $got); if ($r -le 0) { break }; $got += $r }
  if ($got -lt 4) { Write-Host 'The helper did not answer.' -ForegroundColor Red; return $false }
  $len = [BitConverter]::ToInt32($lenBuf, 0)
  $buf = New-Object byte[] $len
  $got = 0
  while ($got -lt $len) { $r = $out.Read($buf, $got, $len - $got); if ($r -le 0) { break }; $got += $r }
  [void]$proc.WaitForExit(5000)
  $reply = [Text.Encoding]::UTF8.GetString($buf, 0, $got)
  if ($reply -match '"ok":\s*true') { Write-Host "Helper answered: $reply" -ForegroundColor Green; return $true }
  Write-Host "Unexpected answer from the helper: $reply" -ForegroundColor Red
  return $false
}

if ($Test) { if (Invoke-HostTest) { exit 0 } else { exit 1 } }

if ($Uninstall) {
  foreach ($k in $RegKeys) { if (Test-Path $k) { Remove-Item $k -Force; Write-Host "Removed $k" } }
  if (Test-Path -LiteralPath $HostDir) { Remove-Item -LiteralPath $HostDir -Recurse -Force; Write-Host "Removed $HostDir" }
  if ($RemoveData -and (Test-Path -LiteralPath $Base)) { Remove-Item -LiteralPath $Base -Recurse -Force; Write-Host "Removed $Base (shared points file)" }
  Write-Host 'Done. Each browser keeps its own points from now on.' -ForegroundColor Green
  exit 0
}

# ----- install -----
$ids = @($ExtensionIds | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim().ToLower() } | Where-Object { $_ })
foreach ($id in $ids) {
  if ($id -notmatch '^[a-p]{32}$') { Write-Host "'$id' doesn't look like an extension ID (32 letters a-p)." -ForegroundColor Red; exit 1 }
}
if (-not $ids.Count) {
  Write-Host 'Looking for StudySentry in Chrome, Edge and Brave...'
  $found = Find-ExtensionIds
  foreach ($id in $found.Keys) { Write-Host ("  found {0} in {1}" -f $id, (($found[$id] | Select-Object -Unique) -join ', ')) }
  $ids = @($found.Keys)
}
if (-not $ids.Count) {
  Write-Host 'Could not find StudySentry. Open Parent settings in each browser, copy the extension ID under' -ForegroundColor Yellow
  Write-Host '"Share points across browsers", and run:  .\install-sync.ps1 -ExtensionIds <id1>,<id2>' -ForegroundColor Yellow
  exit 1
}

$src = $PSScriptRoot
foreach ($f in @('studysentry-host.ps1', 'studysentry-host.bat')) {
  if (-not (Test-Path -LiteralPath (Join-Path $src $f))) { Write-Host "Missing $f next to this script." -ForegroundColor Red; exit 1 }
}
New-Item -ItemType Directory -Path $HostDir -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $src 'studysentry-host.ps1') -Destination $HostDir -Force
Copy-Item -LiteralPath (Join-Path $src 'studysentry-host.bat') -Destination $HostDir -Force

$manifest = [ordered]@{
  name = $HostName
  description = 'StudySentry points sharing between browsers'
  path = (Join-Path $HostDir 'studysentry-host.bat')
  type = 'stdio'
  allowed_origins = @($ids | Select-Object -Unique | ForEach-Object { "chrome-extension://$_/" })
}
[IO.File]::WriteAllText($ManifestPath, ($manifest | ConvertTo-Json -Depth 3), (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Wrote $ManifestPath"

foreach ($k in $RegKeys) {
  New-Item -Path $k -Force | Out-Null
  Set-ItemProperty -Path $k -Name '(default)' -Value $ManifestPath
  Write-Host "Registered $k"
}

if (Invoke-HostTest) {
  Write-Host ''
  Write-Host 'Done. Now reload StudySentry in each browser (or restart them) and press "Sync now" in Parent settings.' -ForegroundColor Green
  Write-Host 'Use the same parent PIN in every browser.' -ForegroundColor Green
} else {
  Write-Host 'The helper was registered but did not answer the test. See the README troubleshooting section.' -ForegroundColor Yellow
}
