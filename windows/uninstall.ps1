[CmdletBinding()]
param([switch]$RemoveData)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'This uninstaller only runs on Windows.' }
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$taskName = "Eggfin-US-Failover-$($identity.User.Value)"
$dir = Join-Path $env:LOCALAPPDATA 'Eggfin\SubstoreUSFailover'
$task = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
if ($task) {
    if ($task.State -eq 'Running') {
        Stop-ScheduledTask -TaskName $taskName -TaskPath '\'
    }
    Unregister-ScheduledTask -TaskName $taskName -TaskPath '\' -Confirm:$false
    Write-Host 'Monitor scheduled task removed.'
} else {
    Write-Host 'No monitor scheduled task was found.'
}
if ($RemoveData -and (Test-Path -LiteralPath $dir -PathType Container)) {
    # Only remove known tool files, never recurse or delete unrelated data.
    foreach ($name in @('sticky_watchdog.py', 'controller.json', 'watchdog.log', 'watchdog.log.1', 'watchdog.log.2')) {
        $file = Join-Path $dir $name
        if (Test-Path -LiteralPath $file -PathType Leaf) {
            Remove-Item -LiteralPath $file
        }
    }
    if (-not (Get-ChildItem -LiteralPath $dir -Force)) { Remove-Item -LiteralPath $dir }
    Write-Host 'Known local monitor files removed.'
} else {
    Write-Host "Local files retained: $dir"
}
Write-Host 'Remove the sticky subscription override in Clash Verge to restore native fallback.'
