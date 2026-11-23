[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Exercise the shipped function without executing its current-user Desktop entry point.
$tokens = $null
$errors = $null
$script = Join-Path $PSScriptRoot 'update-regression-shortcut.ps1'
$parsed = [System.Management.Automation.Language.Parser]::ParseFile($script, [ref]$tokens, [ref]$errors)
$body = @($parsed.FindAll({ param($node)
    $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Set-RegressionShortcut'
}, $false))
if ($errors.Count -or $body.Count -ne 1) { throw 'Cannot load the shortcut function for the isolated test.' }
. ([scriptblock]::Create($body[0].Extent.Text))

function Assert-That($Condition, $Label) { if (-not $Condition) { throw $Label } }
function Assert-Rejected([scriptblock]$Action, [string]$MessagePattern) {
    try { $null = & $Action } catch {
        if ($_.Exception.Message -like $MessagePattern) { return }
        throw
    }
    throw "Expected rejection: $MessagePattern"
}

$repo = Split-Path -Parent $PSScriptRoot
$evidence = Join-Path $repo ('acceptance-results\regression-shortcut-smoke\' + [guid]::NewGuid().ToString('N'))
$mockDesktop = (New-Item -ItemType Directory -Path (Join-Path $evidence 'mock-desktop') -Force).FullName
$artifacts = (New-Item -ItemType Directory -Path (Join-Path $evidence 'mock-artifacts') -Force).FullName
$old = Join-Path $mockDesktop 'previous.exe'
$candidatePath = Join-Path $artifacts 'Plan-Cabin-Regression-Synthetic.exe'
$shellExe = (Get-Process -Id $PID).Path
Copy-Item -LiteralPath $shellExe -Destination $old
Copy-Item -LiteralPath $shellExe -Destination $candidatePath
$hash = (Get-FileHash -LiteralPath $candidatePath -Algorithm SHA256).Hash
$updater = @{CandidatePath=$candidatePath; ExpectedHash=$hash; ArtifactsRoot=$artifacts; Desktop=$mockDesktop}
$link = Join-Path $mockDesktop 'Plan Cabin Regression.lnk'
$formal = Join-Path $mockDesktop 'Plan Cabin.lnk'
$probe = Join-Path $mockDesktop 'Plan Cabin Update Probe.lnk'
$shell = New-Object -ComObject WScript.Shell
function New-MockLink([string]$Path, [string]$Icon) {
    $shortcut = $shell.CreateShortcut($Path)
    $shortcut.TargetPath = $old
    $shortcut.WorkingDirectory = $mockDesktop
    $shortcut.IconLocation = $Icon
    $shortcut.Description = 'Synthetic test only'
    $shortcut.Save()
}
New-MockLink -Path $formal -Icon "$old,0"
New-MockLink -Path $probe -Icon "$old,0"
$siblings = @(Get-FileHash -LiteralPath $formal,$probe | Select-Object -ExpandProperty Hash)

Assert-Rejected { Set-RegressionShortcut @updater } '*Plan Cabin Regression.lnk*'
Assert-That (-not (Test-Path -LiteralPath $link)) 'Missing link must not be created.'
New-MockLink -Path $link -Icon "$old,-2"
$before = (Get-FileHash -LiteralPath $link).Hash
Assert-Rejected { Set-RegressionShortcut @updater -ExpectedHash ('0' * 64) } '*SHA256 does not match*'
Assert-Rejected { Set-RegressionShortcut @updater -ArtifactsRoot $mockDesktop } '*under this repository*'
Assert-That ((Get-FileHash -LiteralPath $link).Hash -eq $before) 'Invalid candidates must not modify the link.'

$result = Set-RegressionShortcut @updater
Assert-That ($result.Changed -and $result.Target -eq $candidatePath -and $result.WorkingDirectory -eq $artifacts -and $result.Icon -eq "$candidatePath,-2") 'Target, workdir or executable icon did not update.'
$before = (Get-FileHash -LiteralPath $link).Hash
Assert-That (-not (Set-RegressionShortcut @updater).Changed -and (Get-FileHash -LiteralPath $link).Hash -eq $before) 'Idempotent execution must not rewrite the shortcut.'

$custom = "$shellExe,0"
New-MockLink -Path $link -Icon $custom
$result = Set-RegressionShortcut @updater
Assert-That ($result.Icon -eq $custom -and $shell.CreateShortcut($link).Description -eq 'Synthetic test only') 'Unrelated icon and description must be preserved.'

$withArgs = $shell.CreateShortcut($link)
$withArgs.Arguments = '--synthetic'
$withArgs.Save()
$before = (Get-FileHash -LiteralPath $link).Hash
Assert-Rejected { Set-RegressionShortcut @updater } '*without launch arguments*'
Assert-That ((Get-FileHash -LiteralPath $link).Hash -eq $before) 'Existing launch arguments must stop the update.'
$after = @(Get-FileHash -LiteralPath $formal,$probe | Select-Object -ExpandProperty Hash)
Assert-That (($siblings -join ',') -eq ($after -join ',')) 'Unrelated shortcuts changed.'
Write-Output "PASS: missing, wrong hash/root, update/read-back, idempotence, independent icon, arguments, unrelated shortcuts. Evidence: $evidence"
