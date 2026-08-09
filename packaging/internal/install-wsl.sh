#!/usr/bin/env bash
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
vsix_path="$script_dir/iview-0.4.3.vsix"

if [[ ! -f "$vsix_path" ]]; then
  echo "VSIX not found: $vsix_path" >&2
  exit 1
fi

if ! command -v code >/dev/null 2>&1; then
  echo "The VS Code 'code' command is not available in PATH." >&2
  exit 1
fi

code --install-extension "$vsix_path" --force

if ! code --list-extensions --show-versions | grep -Eq '^kim0woo\.iview@0\.4\.3$'; then
  echo "iView 0.4.3 was not found after installation." >&2
  exit 1
fi

echo "Installed: kim0woo.iview@0.4.3"
