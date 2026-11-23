[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Candidate,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$Sha256
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Set-RegressionShortcut {
    param([string]$CandidatePath, [string]$ExpectedHash, [string]$ArtifactsRoot, [string]$Desktop)

    if ($CandidatePath -notmatch '^[A-Za-z]:[\\/]') { throw 'Pass an absolute local candidate path.' }
    $root = Get-Item -LiteralPath $ArtifactsRoot
    $exe = Get-Item -LiteralPath $CandidatePath
    $comparison = [StringComparison]::OrdinalIgnoreCase
    $prefix = $root.FullName.TrimEnd('\') + '\'
    if (-not $root.PSIsContainer -or $exe.PSIsContainer -or
        -not $exe.FullName.StartsWith($prefix, $comparison) -or
        $exe.Name -notmatch '^Plan-Cabin-Regression-[\w.-]+\.exe$') {
        throw 'Use a named Plan-Cabin-Regression executable under this repository''s acceptance-results.'
    }
    $entry = $exe
    while ($null -ne $entry) {
        if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked candidate paths are not accepted.' }
        if ($entry.FullName.Equals($root.FullName, $comparison)) { break }
        $entry = if ($entry -is [IO.FileInfo]) { $entry.Directory } else { $entry.Parent }
    }
    if ((Get-FileHash -LiteralPath $exe.FullName -Algorithm SHA256).Hash -ine $ExpectedHash) {
        throw 'Candidate SHA256 does not match the verified artifact.'
    }

    if ([string]::IsNullOrWhiteSpace($Desktop)) { throw 'Current user desktop directory is unavailable.' }
    $link = Get-Item -LiteralPath (Join-Path $Desktop 'Plan Cabin Regression.lnk')
    if ($link.PSIsContainer -or ($link.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Expected an existing ordinary Plan Cabin Regression.lnk file.'
    }
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($link.FullName)
    $previousTarget = $shortcut.TargetPath
    if ($previousTarget -notmatch '\.exe$' -or $shortcut.Arguments) {
        throw 'Expected an existing executable shortcut without launch arguments.'
    }
    $icon = $shortcut.IconLocation
    if ($icon -match '^(.*),\s*(-?\d+)$' -and $Matches[1].Trim().Trim('"').Equals($previousTarget, $comparison)) {
        $icon = "$($exe.FullName),$($Matches[2])"
    }

    $changed = -not [string]::Equals($previousTarget, $exe.FullName, $comparison) -or
        -not [string]::Equals($shortcut.WorkingDirectory, $exe.DirectoryName, $comparison) -or $shortcut.IconLocation -cne $icon
    if ($changed) {
        $shortcut.TargetPath = $exe.FullName
        $shortcut.WorkingDirectory = $exe.DirectoryName
        if ($shortcut.IconLocation -cne $icon) { $shortcut.IconLocation = $icon }
        $shortcut.Save()
    }
    $actual = $shell.CreateShortcut($link.FullName)
    if (-not [string]::Equals($actual.TargetPath, $exe.FullName, $comparison) -or
        -not [string]::Equals($actual.WorkingDirectory, $exe.DirectoryName, $comparison) -or
        $actual.IconLocation -ine $icon -or $actual.Arguments) {
        throw 'Shortcut read-back mismatch. Inspect it before launching.'
    }
    [pscustomobject]@{
        Shortcut = $link.FullName
        PreviousTarget = $previousTarget
        Target = $actual.TargetPath
        WorkingDirectory = $actual.WorkingDirectory
        Icon = $actual.IconLocation
        Changed = $changed
    }
}

$artifactDirectory = Join-Path (Split-Path -Parent $PSScriptRoot) 'acceptance-results'
$currentUserDesktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::DesktopDirectory)
Set-RegressionShortcut -CandidatePath $Candidate -ExpectedHash $Sha256 -ArtifactsRoot $artifactDirectory -Desktop $currentUserDesktop
