#!/bin/bash
# Downloads the llama.cpp server and a small model for Local AI. Both are checksum-verified.
set -euo pipefail
dir="${1:-$HOME/.local/share/nus-linux}"
mkdir -p "$dir"; cd "$dir"

fetch() { # url file sha256
  [ -f "$2" ] && echo "$3  $2" | sha256sum -c --quiet 2>/dev/null && return
  curl -fL --retry 3 -C - -o "$2.part" "$1"
  echo "$3  $2.part" | sha256sum -c --quiet || { rm -f "$2.part"; echo "Checksum mismatch: $2" >&2; exit 1; }
  mv "$2.part" "$2"
}

tag=b13738
fetch "https://github.com/ggml-org/llama.cpp/releases/download/$tag/llama-$tag-bin-ubuntu-x64.tar.gz" llama.tar.gz \
  f7314b66fe1cdc0493b0fdd0eaac72dabca5226d16e442d544f969579c786de4
rm -rf llama; mkdir llama; tar -xzf llama.tar.gz -C llama --strip-components=1

repo=unsloth/Qwen3.5-0.8B-GGUF
file=Qwen3.5-0.8B-Q4_K_M.gguf
sha=$(curl -fsSL "https://huggingface.co/api/models/$repo/tree/main" |
  python3 -c 'import sys,json; print(next(f["lfs"]["oid"] for f in json.load(sys.stdin) if f["path"]==sys.argv[1]))' "$file")
fetch "https://huggingface.co/$repo/resolve/main/$file" qwen.gguf "$sha"
wtag=b5907
fetch "https://github.com/ggml-org/whisper.cpp/releases/download/$wtag/whisper-bin-ubuntu-x64.tar.gz" whisper.tar.gz \
  a6199027fe5b4239c84171d2bca4c0ff44ec86a515494d5a39b237b212d429bd
rm -rf whisper; mkdir whisper; tar -xzf whisper.tar.gz -C whisper --strip-components=1

repo=ggerganov/whisper.cpp
file=ggml-base.en-q5_1.bin
sha=$(curl -fsSL "https://huggingface.co/api/models/$repo/tree/main" |
  python3 -c 'import sys,json; print(next(f["lfs"]["oid"] for f in json.load(sys.stdin) if f["path"]==sys.argv[1]))' "$file")
fetch "https://huggingface.co/$repo/resolve/main/$file" whisper.bin "$sha"
echo "Local AI and voice are ready."
