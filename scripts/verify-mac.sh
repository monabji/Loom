#!/bin/bash
set -euo pipefail

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
case "$1" in
  *.pkg)
    # Only install on a disposable runner, never replace an existing user app.
    app="$HOME/Applications/Loom.app"
    [[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && ! -e "$app" ]] || {
      echo 'Use a fresh GitHub-hosted macOS runner for the installation test.' >&2
      exit 1
    }
    installer -pkg "$1" -target CurrentUserHomeDirectory
    ;;
  *.zip)
    ditto -x -k "$1" "$work"
    app="$work/Loom.app"
    ;;
  *) exit 2 ;;
esac
codesign --verify --deep --strict --verbose "$app"
lipo "$app/Contents/MacOS/Loom" -verify_arch arm64 x86_64
tools="$app/Contents/Resources/toolchain"
lipo "$tools/texlab" -verify_arch arm64 x86_64
"$tools/texlab" --version
"$tools/TinyTeX/bin/universal-darwin/synctex" help >/dev/null
LOOM_E2E_EXECUTABLE="$app/Contents/MacOS/Loom" npx playwright test tests/e2e/installer.spec.ts
