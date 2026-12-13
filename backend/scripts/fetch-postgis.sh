#!/usr/bin/env bash
# Arch Linux only: downloads PostGIS and its libraries into backend/.postgis without installing
# anything system-wide. Prefer `sudo pacman -S postgis` when you have sudo.
set -euo pipefail

cd "$(dirname "$0")/.."
DIR=".postgis"
mkdir -p "$DIR/pkgs" "$DIR/root"

for pkg in postgis geos proj protobuf-c; do
  read -r name version <<<"$(pacman -Sp --print-format '%n %v' "$pkg" | awk -v n="$pkg" '$1 == n')"
  file="$name-$version-x86_64.pkg.tar.zst"
  if [ ! -f "$DIR/pkgs/$file" ]; then
    # The Arch archive keeps every version, so this works even when mirrors have moved on.
    curl -fsSL -o "$DIR/pkgs/$file" "https://archive.archlinux.org/packages/${name:0:1}/$name/$file"
  fi
  tar --zstd -xf "$DIR/pkgs/$file" -C "$DIR/root" 2>/dev/null
  echo "Unpacked $file"
done
