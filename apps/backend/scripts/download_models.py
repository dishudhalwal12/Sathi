#!/usr/bin/env python3
"""Download the runtime model weights at Docker build time.

The judge's machine must boot with no network and no API keys, so the image
ships Whisper small int8 + Kokoro int8. This script is intentionally standalone
and idempotent: it uses the Hugging Face cache and skips existing files.

Two failure modes are handled explicitly, because both look like "the network is
broken" while producing no output at all:

* **Wrong cache root.** The old default was the Docker path ``/models/...``,
  which on Windows resolves to ``\\models`` at the drive root and dies with
  ``PermissionError``. Defaults now come from :mod:`app.core.config`
  (``REPO_ROOT/.models``); the Docker image still overrides them with
  ``HF_HOME`` / ``KOKORO_MODEL_DIR``.
* **Stale Hugging Face locks.** A killed download leaves ``<hub>/.locks`` (and
  ``blobs/**/<etag>.lock``) behind, and the next run can then wait on it
  forever without printing anything. Hugging Face treats these locks as
  best-effort — cache correctness comes from the atomic renames — so it is safe
  to drop whatever an interrupted run left; we do that before downloading.
"""

from __future__ import annotations

import argparse
import os
import shutil
import sys
import urllib.error
import urllib.request
from collections.abc import Mapping
from pathlib import Path

# apps/backend/scripts/download_models.py -> apps/backend (also /app in Docker).
BACKEND_DIR = Path(__file__).resolve().parents[1]

KOKORO_BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"
KOKORO_FILES = ("kokoro-v1.0.int8.onnx", "voices-v1.0.bin")

#: What ``huggingface_hub`` / ``filelock`` leave behind after an interrupted run.
LOCK_DIR_NAME = ".locks"
LOCK_FILE_SUFFIX = ".lock"

#: Environment as the caller set it, captured before ``app.core.config`` is
#: imported: that module fills in ``HF_HOME`` / ``HF_HUB_CACHE`` with
#: ``os.environ.setdefault``, which would otherwise be indistinguishable from an
#: explicit override (and ``HF_HOME=X`` alone must keep the cache under ``X``).
_ORIGINAL_ENV = {
    name: os.environ.get(name) for name in ("HF_HOME", "HF_HUB_CACHE", "KOKORO_MODEL_DIR")
}


def repo_root() -> Path:
    """Repository root, mirroring ``app.core.config.REPO_ROOT``.

    Docker flattens the backend to ``/app``, so never assume a grandparent
    directory exists.
    """
    parents = BACKEND_DIR.parents
    return parents[1] if len(parents) > 1 else BACKEND_DIR


def default_model_dirs() -> tuple[Path, Path]:
    """``(hf_home, kokoro_dir)`` defaults, shared with :mod:`app.core.config`.

    The Docker build runs this script *before* ``app/`` is copied into the
    image, so importing the settings module is best effort; the fallback
    reproduces the same ``REPO_ROOT/.models`` layout.
    """
    try:
        if str(BACKEND_DIR) not in sys.path:
            sys.path.insert(0, str(BACKEND_DIR))
        from app.core.config import DEFAULT_HF_HOME, DEFAULT_KOKORO_DIR

        return Path(DEFAULT_HF_HOME), Path(DEFAULT_KOKORO_DIR)
    except Exception:  # noqa: BLE001 - build stage has no app package at all
        models = repo_root() / ".models"
        return models / "huggingface", models / "kokoro"


def resolve_cache_dirs(
    env: Mapping[str, str | None],
    default_hf_home: Path,
    default_kokoro_dir: Path,
) -> tuple[Path, Path, Path]:
    """``(hf_home, hub_cache, kokoro_dir)`` from the caller's environment."""
    hf_home = Path(env.get("HF_HOME") or default_hf_home).expanduser()
    hub_cache = Path(env.get("HF_HUB_CACHE") or hf_home / "hub").expanduser()
    kokoro_dir = Path(env.get("KOKORO_MODEL_DIR") or default_kokoro_dir).expanduser()
    return hf_home, hub_cache, kokoro_dir


def find_lock_paths(root: Path) -> list[Path]:
    """Every lock artifact below ``root``.

    ``os.walk`` is used instead of ``Path.rglob`` because Python 3.13's glob
    skips dot-prefixed names, and the directories we care about are all hidden.
    """
    found: list[Path] = []
    if not root.is_dir():
        return found
    for dirpath, dirnames, filenames in os.walk(root):
        for name in list(dirnames):
            if name == LOCK_DIR_NAME:
                found.append(Path(dirpath) / name)
                dirnames.remove(name)  # the whole tree goes away together
        for name in filenames:
            if name == LOCK_DIR_NAME or name.endswith(LOCK_FILE_SUFFIX):
                found.append(Path(dirpath) / name)
    return sorted(found)


def clear_stale_locks(*roots: Path) -> int:
    """Delete leftover lock artifacts so a retried download cannot block.

    ``filelock`` retries a lock file it cannot acquire, silently and forever
    (only an INFO log every ten seconds). A killed download leaves that file
    behind, which is why the previous run sat at 3 MB for twelve minutes with no
    output. Hugging Face documents these locks as best-effort — the cache stays
    correct because every download lands via an atomic rename — and this script
    is the only writer of the cache, so anything still there is stale.

    Returns the number of artifacts removed.
    """
    removed = 0
    seen: set[Path] = set()
    for root in roots:
        for path in find_lock_paths(root):
            if path in seen:
                continue
            seen.add(path)
            try:
                if path.is_dir():
                    shutil.rmtree(path)
                else:
                    path.unlink()
            except OSError as exc:
                print(f"  warning: could not remove {path}: {exc}", file=sys.stderr)
                continue
            removed += 1
            print(f"  cleared stale lock: {path}")
    return removed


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


def _size_mb(path: Path) -> float:
    return sum(f.stat().st_size for f in path.rglob("*") if f.is_file()) / 1e6


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--whisper", default=os.environ.get("STT_MODEL", "Systran/faster-whisper-small"))
    parser.add_argument("--skip-kokoro", action="store_true")
    parser.add_argument("--skip-whisper", action="store_true")
    parser.add_argument(
        "--keep-locks",
        action="store_true",
        help="do not clear leftover Hugging Face lock files (debugging only)",
    )
    args = parser.parse_args()

    default_hf_home, default_kokoro_dir = default_model_dirs()
    hf_home, hub_cache, kokoro_dir = resolve_cache_dirs(
        _ORIGINAL_ENV, default_hf_home, default_kokoro_dir
    )

    for directory in dict.fromkeys((hf_home, hub_cache, kokoro_dir)):
        try:
            directory.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            print(f"error: cannot create {directory}: {exc}", file=sys.stderr)
            print(
                "hint: HF_HOME / HF_HUB_CACHE / KOKORO_MODEL_DIR point somewhere "
                "unwritable on this OS (Windows resolves '/models' to the drive root)",
                file=sys.stderr,
            )
            return 2

    # Keep the libraries and any child process on the same cache, overriding the
    # defaults app.core.config injected while we imported it.
    os.environ["HF_HOME"] = str(hf_home)
    os.environ["HF_HUB_CACHE"] = str(hub_cache)

    print(f"HF cache:     {hub_cache}")
    print(f"Kokoro cache: {kokoro_dir}")
    if args.keep_locks:
        print("  lock cleanup skipped (--keep-locks)")
    else:
        # ``hf_home`` covers older layouts that locked above the hub directory.
        cleared = clear_stale_locks(hub_cache, hf_home)
        print(f"  cleared {cleared} stale lock(s)" if cleared else "  no stale locks found")

    failed = False

    if not args.skip_whisper:
        from huggingface_hub import snapshot_download

        print(f"Whisper: {args.whisper}")
        try:
            path = snapshot_download(
                repo_id=args.whisper,
                allow_patterns=["*.json", "*.txt", "*.bin", "*.model", "*.onnx"],
                cache_dir=str(hub_cache),
            )
        except Exception as exc:  # noqa: BLE001 - report, keep going for Kokoro
            failed = True
            print(f"  error: {exc}", file=sys.stderr)
            print(
                f"  hint: if this hung with no output, remove {hub_cache / LOCK_DIR_NAME} and retry",
                file=sys.stderr,
            )
        else:
            print(f"  ready: {path} ({_size_mb(Path(path)):.0f} MB)")

    if not args.skip_kokoro:
        print(f"Kokoro: {kokoro_dir}")
        for name in KOKORO_FILES:
            try:
                download(f"{KOKORO_BASE}/{name}", kokoro_dir / name)
            except (urllib.error.URLError, OSError) as exc:
                failed = True
                print(f"  error: {name}: {exc}", file=sys.stderr)

    if failed:
        print("Model download incomplete — see the errors above.", file=sys.stderr)
        return 1

    print("Model download complete.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
