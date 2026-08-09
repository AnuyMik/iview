$ErrorActionPreference = "Stop"

$vsixPath = Join-Path $PSScriptRoot "iview-0.4.3.vsix"
if (-not (Test-Path $vsixPath)) {
    throw "VSIX not found: $vsixPath"
}

if (-not (Get-Command code -ErrorAction SilentlyContinue)) {
    throw "The VS Code 'code' command is not available in PATH."
}

& code --install-extension $vsixPath --force
if ($LASTEXITCODE -ne 0) {
    throw "iView installation failed with exit code $LASTEXITCODE."
}

$installed = & code --list-extensions --show-versions |
    Select-String -Pattern '^kim0woo\.iview@0\.4\.3$'
if (-not $installed) {
    throw "iView 0.4.3 was not found after installation."
}

Write-Host "Installed: kim0woo.iview@0.4.3"
