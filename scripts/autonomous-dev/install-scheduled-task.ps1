[CmdletBinding()]
param(
  [string]$TaskName = 'T3-Codian-AutonomousDev',
  [ValidateRange(1, 23)][int]$IntervalHours = 4,
  [string]$RepoRoot = '',
  [switch]$Enable
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($RepoRoot)) {
  $RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
}

# Registers a Windows Task Scheduler job that invokes the controlled Node runner.
# Without -Enable this script only prints the plan; it never creates a task.
# Enabling a long-running background task requires explicit user approval.

$runner = Join-Path $RepoRoot 'scripts\autonomous-dev\runner.mjs'
$configPath = Join-Path $RepoRoot 'scripts\autonomous-dev\config.json'
if (-not (Test-Path -LiteralPath $runner -PathType Leaf)) {
  throw "Runner not found: $runner"
}
if (-not (Test-Path -LiteralPath $configPath -PathType Leaf)) {
  throw "Config not found: $configPath"
}

$Node = (Get-Command node -ErrorAction Stop).Source
$Arguments = "`"$runner`" run --scheduled"
$Description = 'T3-Codian 100-day autonomous development round. The runner enforces the day-100 stop, daily run/budget caps, backoff, circuit breaker, single-instance lock, and pause/stop markers.'

Write-Output "[autonomous-dev] Task name    : $TaskName"
Write-Output "[autonomous-dev] Schedule     : every $IntervalHours hour(s), starting ~5 minutes after registration"
Write-Output "[autonomous-dev] Execute      : $Node"
Write-Output "[autonomous-dev] Arguments    : $Arguments"
Write-Output "[autonomous-dev] Working dir  : $RepoRoot"
Write-Output "[autonomous-dev] Config       : $configPath (maxRunsPerDay / maxDailyBudgetUsd / maxRuntimeMinutes / endDate)"
Write-Output '[autonomous-dev] Controls     : node scripts/autonomous-dev/runner.mjs status|pause|resume|stop|unstop|reset-circuit'
Write-Output '[autonomous-dev] Logs/state   : <repo>/.autonomous-dev/ (gitignored)'
Write-Output '[autonomous-dev] Risk notes    : runs `claude -p --permission-mode dontAsk --allowedTools <allowlist> --max-budget-usd <cap>`;'
Write-Output '[autonomous-dev]                a best-effort PreToolUse guard blocks push/tag/merge/release/publish, main-branch switches,'
Write-Output '[autonomous-dev]                real-vault access (E:\Documents\Obsidian-Vault) and safety-boundary edits. It is not a sandbox;'
Write-Output '[autonomous-dev]                isolation also relies on the dontAsk allowlist and reviewing commits on feat/autonomous-dev.'
Write-Output '[autonomous-dev]                It consumes model quota/cost; daily budget is capped by the runner.'

if (-not $Enable) {
  Write-Output ''
  Write-Output '[autonomous-dev] DRY RUN: no scheduled task was created or modified.'
  Write-Output '[autonomous-dev] Re-run with -Enable ONLY after the user explicitly approves background scheduling.'
  exit 0
}

$Action = New-ScheduledTaskAction -Execute $Node -Argument $Arguments -WorkingDirectory $RepoRoot
$Trigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(5)) -RepetitionInterval (New-TimeSpan -Hours $IntervalHours)
$Settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 100) `
  -MultipleInstances IgnoreNew `
  -RestartCount 1 `
  -RestartInterval (New-TimeSpan -Minutes 10)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Description $Description -Force | Out-Null
Write-Output "[autonomous-dev] Registered scheduled task '$TaskName'."
