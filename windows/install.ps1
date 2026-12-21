# Windows PowerShell 5.1 / PowerShell 7 on Windows. Run as your normal login user.
[CmdletBinding()]
param([ValidateRange(0, 65535)][int]$Port = 0)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'This installer only runs on Windows.' }

$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$taskName = "Eggfin-US-Failover-$($identity.User.Value)"
$dir = Join-Path $env:LOCALAPPDATA 'Eggfin\SubstoreUSFailover'
$source = Join-Path (Split-Path -Parent $PSScriptRoot) 'mac\sticky_watchdog.py'
if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw 'Download or clone the whole repository first.' }
if (Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue) {
    throw 'A monitor task already exists. Run windows\uninstall.ps1 first.'
}
if (Test-Path -LiteralPath $dir) {
    throw 'Previous local monitor files exist. Review them, then use windows\uninstall.ps1 -RemoveData before reinstalling.'
}

# Resolve the actual interpreter, not a launcher or Microsoft Store alias.
$python = $null
$launcher = Get-Command py.exe -ErrorAction SilentlyContinue
if ($launcher) {
    $result = & $launcher.Source -3 -c 'import sys; print(sys.executable)'
    if ($LASTEXITCODE -eq 0) { $python = ($result | Select-Object -Last 1).Trim() }
}
if (-not $python) {
    $command = Get-Command python.exe -ErrorAction SilentlyContinue
    if ($command) {
        $result = & $command.Source -c 'import sys; print(sys.executable)'
        if ($LASTEXITCODE -eq 0) { $python = ($result | Select-Object -Last 1).Trim() }
    }
}
if (-not $python -or -not (Test-Path -LiteralPath $python -PathType Leaf)) {
    throw 'Install Python 3 for this user first.'
}
$pythonw = Join-Path (Split-Path -Parent $python) 'pythonw.exe'
if (-not (Test-Path -LiteralPath $pythonw -PathType Leaf)) {
    throw 'pythonw.exe not found. Install the standard Windows Python distribution.'
}
if ($Port -eq 0) {
    $value = Read-Host 'Clash Verge LOCAL HTTP controller port (press Enter for 9090)'
    if ([string]::IsNullOrWhiteSpace($value)) { $Port = 9090 }
    elseif (-not [int]::TryParse($value, [ref]$Port) -or $Port -lt 1 -or $Port -gt 65535) {
        throw 'Invalid controller port.'
    }
}
$secret = Read-Host 'Local Clash Verge controller secret (hidden input)' -AsSecureString
try {
    if ($secret.Length -eq 0) { throw 'A non-empty controller secret is required.' }
    # No key argument on Windows: user-bound DPAPI ciphertext, no plaintext in JSON.
    $encrypted = ConvertFrom-SecureString -SecureString $secret
} finally {
    $secret.Dispose()
}

$null = New-Item -ItemType Directory -Path $dir -Force
# Limit local files to the login user and SYSTEM; do not touch parent directory ACLs.
$acl = New-Object System.Security.AccessControl.DirectorySecurity
$acl.SetOwner($identity.User)
$acl.SetAccessRuleProtection($true, $false)
$inherit = [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit
foreach ($sid in @($identity.User, [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) {
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
        $sid, [System.Security.AccessControl.FileSystemRights]::FullControl, $inherit,
        [System.Security.AccessControl.PropagationFlags]::None, [System.Security.AccessControl.AccessControlType]::Allow)
    $acl.AddAccessRule($rule)
}
Set-Acl -LiteralPath $dir -AclObject $acl
$watchdog = Join-Path $dir 'sticky_watchdog.py'
$config = Join-Path $dir 'controller.json'
$log = Join-Path $dir 'watchdog.log'
Copy-Item -LiteralPath $source -Destination $watchdog
@{port = $Port; secret_dpapi = $encrypted} | ConvertTo-Json -Compress |
    Set-Content -LiteralPath $config -Encoding UTF8
Remove-Variable encrypted

# Refuse activation if the API credentials, group name or sticky override do not work.
& $python $watchdog --config $config --check
if ($LASTEXITCODE -ne 0) {
    throw 'Preflight failed; no scheduled task was installed. Fix Clash Verge and use uninstall.ps1 -RemoveData before retrying.'
}

$arguments = ('"{0}" --config "{1}" --log-file "{2}"' -f $watchdog, $config, $log)
$action = New-ScheduledTaskAction -Execute $pythonw -Argument $arguments -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
$principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
$null = Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $action -Trigger $trigger `
    -Principal $principal -Settings $settings -Description 'US-only sticky Mihomo failover watchdog'
Start-ScheduledTask -TaskName $taskName -TaskPath '\'
Write-Host "Task registered and start requested: $taskName"
Write-Host "Check task state and log: $log"
Write-Host 'Select the US failover group in Main, OpenAI and AI on this computer.'
