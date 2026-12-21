<#
.SYNOPSIS
Deploys the T3-Codian plugin build into an Obsidian vault.

.DESCRIPTION
Copies main.js, manifest.json, and styles.css into <vault>\.obsidian\plugins\t-three-codian.
Existing plugin files are backed up outside the vault with SHA-256 verification before
being overwritten, and the target data.json is preserved untouched.
-VaultPath is required and has no default; prefer a throwaway test vault.

.PARAMETER VaultPath
Required. Path to the target Obsidian vault. There is no default; pass a test vault
unless you really intend to update your real Obsidian vault.

.PARAMETER BackupRoot
Directory where backup folders are created. Defaults to %LOCALAPPDATA%\T3-Codian\backups.

.PARAMETER MigrateLegacy
Backs up and removes the legacy .obsidian\plugins\t3-codian folder and copies its
data.json into the new plugin folder when needed.

.PARAMETER DryRun
Prints the target folder, planned backup, and artifact SHA-256 values without writing anything.

.EXAMPLE
pwsh -NoProfile -File .\scripts\deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -DryRun

.EXAMPLE
pwsh -NoProfile -File .\scripts\deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault'

.NOTES
Compatible with Windows PowerShell 5.1 and PowerShell 7+. Does not modify the target data.json.
#>
[CmdletBinding()]
param(
  [string]$VaultPath = '',
  [string]$BackupRoot = (Join-Path $env:LOCALAPPDATA 'T3-Codian\backups'),
  [switch]$MigrateLegacy,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($VaultPath)) { throw "Missing required -VaultPath. Pass -VaultPath <path-to-vault> explicitly; use a throwaway test vault unless you really intend to update your real Obsidian vault (target plugin folder: <vault>\.obsidian\plugins\t-three-codian)." }

$RepoRoot = Split-Path -Parent $PSScriptRoot
$Artifacts = @('main.js', 'manifest.json', 'styles.css')
$TargetPluginDir = Join-Path $VaultPath '.obsidian\plugins\t-three-codian'
$LegacyPluginDir = Join-Path $VaultPath '.obsidian\plugins\t3-codian'

if (-not (Test-Path -LiteralPath $VaultPath -PathType Container)) {
  throw "Vault directory does not exist: $VaultPath"
}
if (-not (Test-Path -LiteralPath (Join-Path $VaultPath '.obsidian') -PathType Container)) {
  throw "Target does not look like an Obsidian Vault (missing '.obsidian' folder): $VaultPath"
}

foreach ($file in $Artifacts) {
  $srcPath = Join-Path $RepoRoot $file
  if (-not (Test-Path -LiteralPath $srcPath -PathType Leaf)) {
    throw "Missing candidate build artifact: $srcPath. Run 'npm run build' first."
  }
}

$Manifest = Get-Content -LiteralPath (Join-Path $RepoRoot 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($Manifest.id -ne 't-three-codian') {
  throw "Unexpected manifest.id '$($Manifest.id)' (expected 't-three-codian')."
}

$DataPath = Join-Path $TargetPluginDir 'data.json'
$LegacySummary = @{
  present = $false
  keys = @()
}

$LegacyPlugin = @{
  present = $false
  dataJson = $false
}
if (Test-Path -LiteralPath $LegacyPluginDir -PathType Container) {
  $LegacyPlugin.present = $true
  $LegacyPlugin.dataJson = Test-Path -LiteralPath (Join-Path $LegacyPluginDir 'data.json') -PathType Leaf
}

if (Test-Path -LiteralPath $DataPath -PathType Leaf) {
  $LegacySummary.present = $true
  try {
    $ParsedData = Get-Content -LiteralPath $DataPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $LegacySummary.keys = @($ParsedData.PSObject.Properties.Name)
  } catch {
    throw "Existing data.json at '$DataPath' is not valid JSON; aborting deploy so user settings are not lost."
  }
}

$SourceHashes = @{}
foreach ($file in $Artifacts) {
  $srcPath = Join-Path $RepoRoot $file
  $hash = (Get-FileHash -LiteralPath $srcPath -Algorithm SHA256).Hash
  $len = (Get-Item -LiteralPath $srcPath).Length
  $SourceHashes[$file] = @{ sha256 = $hash; bytes = $len }
}

$Timestamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$BackupDir = Join-Path $BackupRoot "t-three-codian-$Timestamp"
$Suffix = 1
while (Test-Path -LiteralPath $BackupDir) {
  $BackupDir = Join-Path $BackupRoot "t-three-codian-$Timestamp-$Suffix"
  $Suffix++
}

if ($DryRun) {
  Write-Output '[deploy-obsidian] DRY RUN (zero writes performed)'
  Write-Output '  WARNING: A real run writes into the plugin folder shown below. Unless this is a throwaway test vault, it modifies your real Obsidian vault; keep -DryRun or point -VaultPath at a test vault.'
  Write-Output "  Target vault     : $VaultPath"
  Write-Output "  Source root      : $RepoRoot"
  Write-Output "  Target plugin dir: $TargetPluginDir"
  Write-Output "  Planned backup   : $BackupDir"
  Write-Output "  data.json present: $($LegacySummary.present) (keys: $($LegacySummary.keys -join ', '))"
  Write-Output "  Legacy plugin dir: $($LegacyPlugin.present) ($LegacyPluginDir)"
  Write-Output "  Migrate legacy   : $([bool]$MigrateLegacy)"
  foreach ($file in $Artifacts) {
    $info = $SourceHashes[$file]
    Write-Output "  Artifact $file : $($info.bytes) bytes | SHA256=$($info.sha256)"
  }
  exit 0
}

if ($LegacyPlugin.present -and -not $MigrateLegacy) {
  throw "Detected the legacy plugin folder '$LegacyPluginDir'. Obsidian would load both plugins and ignore the old data.json. Re-run with -MigrateLegacy to back the old folder up outside the vault, carry data.json into '$TargetPluginDir', and remove the old folder; or disable and remove it in Obsidian first."
}

$BackedUpFiles = @()
$ExistingItems = @()
if (Test-Path -LiteralPath $TargetPluginDir -PathType Container) {
  $ExistingItems = @(Get-ChildItem -LiteralPath $TargetPluginDir -File)
}
if ($ExistingItems.Count -gt 0) {
  New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
  foreach ($item in $ExistingItems) {
    $origHash = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash
    $destBackup = Join-Path $BackupDir $item.Name
    Copy-Item -LiteralPath $item.FullName -Destination $destBackup -Force
    $bHash = (Get-FileHash -LiteralPath $destBackup -Algorithm SHA256).Hash
    if ($bHash -ne $origHash) {
      throw "Backup SHA-256 verification failed for $($item.FullName); aborting before touching target!"
    }
    $BackedUpFiles += @{
      name = $item.Name
      bytes = $item.Length
      sha256 = $bHash
    }
  }
  $BackupManifest = @{
    createdAt = (Get-Date).ToString('o')
    vaultPath = $VaultPath
    sourcePluginDir = $TargetPluginDir
    targetVersion = $Manifest.version
    files = $BackedUpFiles
  }
  $BackupManifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $BackupDir 'backup-manifest.json') -Encoding UTF8
} elseif (-not (Test-Path -LiteralPath $TargetPluginDir)) {
  New-Item -ItemType Directory -Force -Path $TargetPluginDir | Out-Null
}

$CopiedArtifacts = @()
try {
  foreach ($file in $Artifacts) {
    $srcPath = Join-Path $RepoRoot $file
    $dstPath = Join-Path $TargetPluginDir $file
    Copy-Item -LiteralPath $srcPath -Destination $dstPath -Force
    $CopiedArtifacts += $dstPath
    $dstHash = (Get-FileHash -LiteralPath $dstPath -Algorithm SHA256).Hash
    if ($dstHash -ne $SourceHashes[$file].sha256) {
      throw "Post-copy SHA-256 verification failed for $dstPath!"
    }
  }
} catch {
  $deployErr = $_
  if ($BackedUpFiles.Count -gt 0) {
    foreach ($entry in $BackedUpFiles) {
      if ($entry.name -eq 'data.json') { continue }
      $backupFile = Join-Path $BackupDir $entry.name
      if (Test-Path -LiteralPath $backupFile -PathType Leaf) {
        Copy-Item -LiteralPath $backupFile -Destination (Join-Path $TargetPluginDir $entry.name) -Force -ErrorAction SilentlyContinue
      }
    }
    throw "Deploy failed and automatically attempted restore from '$BackupDir': $($deployErr.Exception.Message)"
  } else {
    foreach ($created in $CopiedArtifacts) {
      if (Test-Path -LiteralPath $created -PathType Leaf) {
        Remove-Item -LiteralPath $created -Force -ErrorAction SilentlyContinue
      }
    }
    throw "Fresh deploy failed (partial artifacts cleaned up): $($deployErr.Exception.Message)"
  }
}

Write-Output '[deploy-obsidian] DEPLOY SUCCEEDED'
Write-Output "  Target : $TargetPluginDir"
Write-Output "  Backup : $(if ($BackedUpFiles.Count -gt 0) { $BackupDir } else { 'none (fresh install)' }) ($($BackedUpFiles.Count) file(s), data.json preserved untouched)"
foreach ($file in $Artifacts) {
  $info = $SourceHashes[$file]
  Write-Output "  Verified $file : $($info.bytes) bytes | SHA256=$($info.sha256)"
}

if ($LegacyPlugin.present) {
  $LegacyBackupDir = Join-Path $BackupRoot "t3-codian-legacy-$Timestamp"
  New-Item -ItemType Directory -Force -Path $LegacyBackupDir | Out-Null
  Copy-Item -Path (Join-Path $LegacyPluginDir '*') -Destination $LegacyBackupDir -Recurse -Force
  $LegacyDataPath = Join-Path $LegacyPluginDir 'data.json'
  if ($LegacyPlugin.dataJson -and -not (Test-Path -LiteralPath (Join-Path $TargetPluginDir 'data.json') -PathType Leaf)) {
    Copy-Item -LiteralPath $LegacyDataPath -Destination (Join-Path $TargetPluginDir 'data.json') -Force
    Write-Output '  Legacy : copied data.json from the old plugin folder'
  }
  Remove-Item -LiteralPath $LegacyPluginDir -Recurse -Force
  Write-Output "  Legacy : old plugin folder removed (backup: $LegacyBackupDir)"
}
