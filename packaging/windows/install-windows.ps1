# Copyright (c) 2026 Aulenor LLC. All rights reserved.
# Zero-admin per-user Windows installer for Scientifica Desktop (GPUI), CLI, PATH, Start Menu & File Associations.
# Usage: powershell -ExecutionPolicy Bypass -File .\install-windows.ps1

$ErrorActionPreference = "Stop"
$InstallDir = Join-Path $env:LOCALAPPDATA "Scientifica"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
foreach ($bin in @("scientifica-desktop.exe", "scientifica.exe")) {
    $src = Join-Path $ScriptDir $bin
    if (Test-Path $src) {
        Copy-Item -Force $src (Join-Path $InstallDir $bin)
    }
}

# Add %LOCALAPPDATA%\Scientifica to per-user PATH if missing
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*$InstallDir*") {
    [Environment]::SetEnvironmentVariable("Path", "$userPath;$InstallDir", "User")
}

# Register HKCU file associations & scientifica:// protocol pointing to actual InstallDir
$desktopExe = Join-Path $InstallDir "scientifica-desktop.exe"
$cliExe = Join-Path $InstallDir "scientifica.exe"
New-Item -Path "HKCU:\Software\Classes\Scientifica.Document\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "HKCU:\Software\Classes\Scientifica.Document\shell\open\command" -Name "(Default)" -Value "`"$desktopExe`" `"%1`""
New-Item -Path "HKCU:\Software\Classes\scientifica\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "HKCU:\Software\Classes\scientifica" -Name "(Default)" -Value "URL:Scientifica Protocol"
Set-ItemProperty -Path "HKCU:\Software\Classes\scientifica" -Name "URL Protocol" -Value ""
Set-ItemProperty -Path "HKCU:\Software\Classes\scientifica\shell\open\command" -Name "(Default)" -Value "`"$desktopExe`" `"%1`""

foreach ($ext in @(".pdf", ".xfdf", ".bib", ".ris", ".tex", ".ipynb", ".csv", ".tsv", ".fasta", ".fastq", ".pdb", ".cif", ".sdf", ".mol", ".scientifica-pack")) {
    New-Item -Path "HKCU:\Software\Classes\$ext\OpenWithProgids" -Force | Out-Null
    New-ItemProperty -Path "HKCU:\Software\Classes\$ext\OpenWithProgids" -Name "Scientifica.Document" -Value "" -PropertyType String -Force | Out-Null
}

# Create Start Menu shortcut
$startMenu = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut((Join-Path $startMenu "Scientifica.lnk"))
$shortcut.TargetPath = $desktopExe
$shortcut.WorkingDirectory = $InstallDir
$shortcut.Description = "Scientifica — Local-First Scientific PDF Studio & Research Workbench"
$shortcut.Save()

Write-Host "Scientifica installed cleanly to $InstallDir (Desktop + CLI + file associations + scientifica:// protocol)."
