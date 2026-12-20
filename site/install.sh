#!/usr/bin/env bash
# Run only after Bash has parsed the complete function.
install_loom() (
  set -eu
  base=https://github.com/monabji/Loom/releases/download/v1.2.0
  case "$(uname -s):$(uname -m)" in
    Darwin:arm64|Darwin:x86_64)
      file=Loom-1.2.0-macOS-universal-tex.zip
      hash=133a7bc1f47ec363840673b4256b6caaa342b71803ba34dd55320ba691fe8952
      destination="$HOME/Applications"
      target="$destination/Loom.app"
      ;;
    Linux:x86_64)
      file=Loom-1.2.0.AppImage
      hash=880c023c73117a54e86211815916f8aefde468036e07a202715b6d4e78ca706b
      destination="$HOME/.local/bin"
      target="$destination/loom"
      ;;
    *) echo 'Loom requires macOS 13 or later or x86-64 Linux.' >&2; exit 1 ;;
  esac
  mkdir -p "$destination"
  temp=$(mktemp -d "$destination/.loom.XXXXXXXX")
  trap 'rm -rf "$temp"' EXIT
  cd "$temp"

  if [ -e "$target" ] || [ -L "$target" ]; then
    if [[ "$file" != *.AppImage ]] || [ -L "$target" ] || [ ! -f "$target" ] ||
       [ ! -x "$target" ] || ! printf '%s  %s\n' "$hash" "$target" | sha256sum -c -; then
      echo "Move the existing $target aside first. Nothing was replaced." >&2
      exit 1
    fi
  else
    curl -fL --retry 2 "$base/$file" -o "$file"
    case "$file" in
      *.zip)
        printf '%s  %s\n' "$hash" "$file" | shasum -a 256 -c -
        ditto -x -k "$file" .
        test -x Loom.app/Contents/MacOS/Loom
        codesign --verify --deep --strict Loom.app
        mv -n Loom.app "$destination/"
        test ! -e Loom.app
        echo "Opening $target. This preview has not been notarized by Apple."
        open "$target"
        exit 0
        ;;
      *.AppImage)
        printf '%s  %s\n' "$hash" "$file" | sha256sum -c -
        chmod 755 "$file"
        mv -n "$file" "$target"
        test ! -e "$file"
        ;;
    esac
  fi

  # A desktop entry and the first launch use the same FUSE fallback.
  args=()
  if [ ! -r /dev/fuse ] || [ ! -w /dev/fuse ] ||
     { ! command -v fusermount3 >/dev/null && ! command -v fusermount >/dev/null; }; then
    args=(--appimage-extract-and-run)
  fi
  data=${XDG_DATA_HOME:-"$HOME/.local/share"}
  entry="$data/applications/org.loom.workspace.desktop"
  icon=accessories-text-editor
  if [[ "$target" =~ ^[a-zA-Z0-9_./\ -]+$ ]] && [ ! -e "$entry" ] && [ ! -L "$entry" ]; then
    mkdir -p "$data/applications" "$data/icons"
    png=usr/share/icons/hicolor/512x512/apps/loom.png
    if "$target" --appimage-extract "$png" >/dev/null && [ -f "squashfs-root/$png" ]; then
      mv -n "squashfs-root/$png" "$data/icons/org.loom.workspace.png"
      icon=org.loom.workspace
    fi
    cat > loom.desktop <<DESKTOP
[Desktop Entry]
Type=Application
Name=Loom
Exec="$target" ${args[*]}
Icon=$icon
Terminal=false
Categories=Office;
DESKTOP
    mv -n loom.desktop "$entry"
  fi
  cd "$HOME"
  if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    launch_log="$temp/launch.log"
    nohup "$target" "${args[@]}" </dev/null >"$launch_log" 2>&1 &
    launch_pid=$!
    sleep 2
    if ! kill -0 "$launch_pid" 2>/dev/null; then
      echo "Loom was installed, but it could not start. Startup output follows." >&2
      cat "$launch_log" >&2
      exit 1
    fi
    echo "Loom started. Start it again from your applications menu or $target."
  else
    echo "Installed Loom. Start it from your desktop with $target ${args[*]}"
  fi
)
install_loom
