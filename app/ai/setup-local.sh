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

# Checksums are pinned here, not fetched from the download host.
repo=unsloth/Qwen3.5-0.8B-GGUF
rev=6ab461498e2023f6e3c1baea90a8f0fe38ab64d0
file=Qwen3.5-0.8B-Q4_K_M.gguf
fetch "https://huggingface.co/$repo/resolve/$rev/$file" qwen.gguf \
  bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517
wtag=b5907
fetch "https://github.com/ggml-org/whisper.cpp/releases/download/$wtag/whisper-bin-ubuntu-x64.tar.gz" whisper.tar.gz \
  a6199027fe5b4239c84171d2bca4c0ff44ec86a515494d5a39b237b212d429bd
rm -rf whisper; mkdir whisper; tar -xzf whisper.tar.gz -C whisper --strip-components=1

repo=ggerganov/whisper.cpp
rev=5359861c739e955e79d9a303bcbc70fb988958b1
file=ggml-base.en-q5_1.bin
fetch "https://huggingface.co/$repo/resolve/$rev/$file" whisper.bin \
  4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f
echo "Local AI and voice are ready."
