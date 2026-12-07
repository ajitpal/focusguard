<#
  FocusGuard - browser lock-down for Chrome, Edge and Brave (Windows 11)

  Run from an ADMIN PowerShell:
    Set-ExecutionPolicy -Scope Process Bypass
    .\lockdown.ps1                                  # basic lock-down (no private windows, guest or new profiles)
    .\lockdown.ps1 -ExtensionId abcdefghijklmnop... # ALSO force-install FocusGuard from the Chrome Web Store
                                                    # (cannot be removed or switched off) and turn off DevTools
    .\lockdown.ps1 -Undo                            # remove everything this script set

  What it does:
    * Turns off Incognito / InPrivate / Brave private + Tor windows (where the extension wouldn't run)
    * Turns off Guest mode and adding new browser profiles (both would bypass the extension)
    * With -ExtensionId: force-installs the extension in all three browsers and disables DevTools

  Note: these are machine-wide policies (HKLM). Anyone with an administrator account can
  remove them, so your son's Windows account should be a Standard user (see README).
#>
param(
  [string]$ExtensionId = '',
  [string]$UpdateUrl = 'https://clients2.google.com/service/update2/crx',
  [switch]$Undo
)

$ErrorActionPreference = 'Stop'

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host 'Please run this from an ADMINISTRATOR PowerShell window.' -ForegroundColor Red
  exit 1
}

$browsers = @(
  @{ Name = 'Google Chrome';  Key = 'HKLM:\SOFTWARE\Policies\Google\Chrome';
     Values = @{ IncognitoModeAvailability = 1; BrowserGuestModeEnabled = 0; BrowserAddPersonEnabled = 0 } },
  @{ Name = 'Microsoft Edge'; Key = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge';
     Values = @{ InPrivateModeAvailability = 1; BrowserGuestModeEnabled = 0; BrowserAddProfileEnabled = 0 } },
  @{ Name = 'Brave';          Key = 'HKLM:\SOFTWARE\Policies\BraveSoftware\Brave';
     Values = @{ IncognitoModeAvailability = 1; BrowserGuestModeEnabled = 0; BrowserAddPersonEnabled = 0; TorDisabled = 1 } }
)

foreach ($b in $browsers) {
  $key = $b.Key
  if ($Undo) {
    foreach ($name in ($b.Values.Keys + 'DeveloperToolsAvailability')) {
      Remove-ItemProperty -Path $key -Name $name -ErrorAction SilentlyContinue
    }
    $fl = Join-Path $key 'ExtensionInstallForcelist'
    if (Test-Path $fl) {
      Get-Item $fl | Select-Object -ExpandProperty Property | ForEach-Object {
        $v = (Get-ItemProperty -Path $fl -Name $_).$_
        if ($v -like '*;*' -and $ExtensionId -and $v.StartsWith($ExtensionId)) { Remove-ItemProperty -Path $fl -Name $_ }
        elseif (-not $ExtensionId -and $v -like '*clients2.google.com*') { Remove-ItemProperty -Path $fl -Name $_ }
      }
    }
    Write-Host "Removed FocusGuard policies for $($b.Name)" -ForegroundColor Yellow
    continue
  }

  if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
  foreach ($kv in $b.Values.GetEnumerator()) {
    New-ItemProperty -Path $key -Name $kv.Key -Value $kv.Value -PropertyType DWord -Force | Out-Null
  }

  if ($ExtensionId) {
    if ($ExtensionId -notmatch '^[a-p]{32}$') { Write-Host 'That does not look like an extension ID (32 letters a-p).' -ForegroundColor Red; exit 1 }
    New-ItemProperty -Path $key -Name 'DeveloperToolsAvailability' -Value 2 -PropertyType DWord -Force | Out-Null
    $fl = Join-Path $key 'ExtensionInstallForcelist'
    if (-not (Test-Path $fl)) { New-Item -Path $fl -Force | Out-Null }
    $entry = "$ExtensionId;$UpdateUrl"
    $existing = Get-Item $fl | Select-Object -ExpandProperty Property
    $already = $false
    $max = 0
    foreach ($p in $existing) {
      $v = (Get-ItemProperty -Path $fl -Name $p).$p
      if ($v -eq $entry) { $already = $true }
      if ($p -match '^\d+$' -and [int]$p -gt $max) { $max = [int]$p }
    }
    if (-not $already) { New-ItemProperty -Path $fl -Name ([string]($max + 1)) -Value $entry -PropertyType String -Force | Out-Null }
  }
  Write-Host "Applied FocusGuard policies for $($b.Name)" -ForegroundColor Green
}

Write-Host ''
Write-Host 'Done. Close ALL browser windows and reopen them. Check chrome://policy, edge://policy or brave://policy to confirm.' -ForegroundColor Cyan
