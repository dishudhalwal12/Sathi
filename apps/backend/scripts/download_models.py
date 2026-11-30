#!/usr/bin/env python3
"""Download the runtime model weights at Docker build time.

The judge's machine must boot with no network and no API keys, so the image
ships Whisper small int8 + Kokoro int8. This script is intentionally standalone
and idempotent: it uses the Hugging Face cache and skips existing files.
"""

from __future__ import annotations

import argparse
import os
import sys
import urllib.request
from pathlib import Path

KOKORO_BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"
KOKORO_FILES = ("kokoro-v1.0.int8.onnx", "voices-v1.0.bin")


def download(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0:
        print(f"  present: {dest} ({dest.stat().st_size / 1e6:.0f} MB)")
        return
    tmp = dest.with_suffix(dest.suffix + ".part")
    print(f"  downloading {url}")
    with urllib.request.urlopen(url, timeout=120) as response, tmp.open("wb") as handle:
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            handle.write(chunk)
    tmp.replace(dest)
    print(f"  saved: {dest} ({dest.stat().st_size / 1e6:.0f} MB)")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--whisper", default=os.environ.get("STT_MODEL", "Systran/faster-whisper-small"))
    parser.add_argument("--skip-kokoro", action="store_true")
    parser.add_argument("--skip-whisper", action="store_true")
    args = parser.parse_args()

    hf_home = Path(os.environ.get("HF_HOME", "/models/huggingface"))
    hf_home.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("HF_HOME", str(hf_home))
    os.environ.setdefault("HF_HUB_CACHE", str(hf_home / "hub"))

    if not args.skip_whisper:
        from huggingface_hub import snapshot_download

        print(f"Whisper: {args.whisper} -> {hf_home}")
        path = snapshot_download(
            repo_id=args.whisper,
            allow_patterns=["*.json", "*.txt", "*.bin", "*.model", "*.onnx"],
            cache_dir=str(hf_home / "hub"),
        )
        print(f"  ready: {path}")

    if not args.skip_kokoro:
        kokoro_dir = Path(os.environ.get("KOKORO_MODEL_DIR", "/models/kokoro"))
        print(f"Kokoro: {kokoro_dir}")
        for name in KOKORO_FILES:
            download(f"{KOKORO_BASE}/{name}", kokoro_dir / name)

    print("Model download complete.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
