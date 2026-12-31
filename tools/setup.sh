#!/bin/sh
# Downloads the GBDK compiler into .tools, for Mac or Linux. Only needed once.
set -e
cd "$(dirname "$0")/.."
case "$(uname -s) $(uname -m)" in
  "Darwin arm64")  name=gbdk-macos-arm64 sum=36bf2b005d5a87c7c343e0ddafb42f53578bf22e52a78f17c4aa74b80e71bc8a ;;
  "Darwin x86_64") name=gbdk-macos sum=490748e5f100ae2421aef38196ac93c76c2af86efc81edf817bc4d0af725ad44 ;;
  "Linux x86_64")  name=gbdk-linux64 sum=c033dac026b99c080f07c2a659eb25976f65ca114cb15d1570bbb23c99c27e35 ;;
  "Linux aarch64") name=gbdk-linux-arm64 sum=003bdb93b4a46702ec04cb9758be5032431deab024dff5637171183a7cea6f5b ;;
  *) echo "Download GBDK 4.6.0 yourself, then run: make GBDK=path/to/gbdk" >&2; exit 1 ;;
esac
mkdir -p .tools/download
file=.tools/download/$name.tar.gz
curl -fL -o "$file" "https://github.com/gbdk-2020/gbdk-2020/releases/download/4.6.0/$name.tar.gz"
echo "$sum  $file" | shasum -a 256 -c -
tar -xzf "$file" -C .tools
