[CmdletBinding()]
param(
  [string]$TaskName = 'T3-Codian-AutonomousDev',
  [switch]$Enable
)

$ErrorActionPreference = 'Stop'

# Removes the Windows Task Scheduler job created by install-scheduled-task.ps1.
# Without -Enable this script only reports what it would remove.

$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($null -eq $existing) {
  Write-Output "[autonomous-dev] Scheduled task '$TaskName' is not registered."
  exit 0
}

if (-not $Enable) {
  Write-Output "[autonomous-dev] DRY RUN: would unregister scheduled task '$TaskName' (state: $($existing.State))."
  Write-Output '[autonomous-dev] Re-run with -Enable to remove it.'
  exit 0
}

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
Write-Output "[autonomous-dev] Unregistered scheduled task '$TaskName'."
