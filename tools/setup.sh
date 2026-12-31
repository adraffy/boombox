#!/bin/sh
# Downloads the GBDK compiler (Apple silicon Mac) into .tools. Only needed on a new computer.
set -e
cd "$(dirname "$0")/.."
mkdir -p .tools/download
file=.tools/download/gbdk-macos-arm64.tar.gz
curl -fL -o "$file" https://github.com/gbdk-2020/gbdk-2020/releases/download/4.6.0/gbdk-macos-arm64.tar.gz
echo "36bf2b005d5a87c7c343e0ddafb42f53578bf22e52a78f17c4aa74b80e71bc8a  $file" | shasum -a 256 -c -
tar -xzf "$file" -C .tools
