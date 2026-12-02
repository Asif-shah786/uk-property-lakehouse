"""Landing: download a source file into a Unity Catalog Volume, exactly once.

The monthly file always has the same name upstream, so each download is saved
under the release date and fingerprinted with SHA-256. If the same content was
already ingested, the pipeline skips it, which makes re-runs safe (idempotent).
"""

from __future__ import annotations

import hashlib
import os
import shutil
import urllib.request
from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class LandedFile:
    path: str
    sha256: str
    source_url: str
    release: str  # e.g. "2026-11" for a monthly file, "2025" for a yearly file


def sha256_of(path: str, chunk_size: int = 1 << 20) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(chunk_size), b""):
            digest.update(chunk)
    return digest.hexdigest()


def landing_path(volume_root: str, kind: str, release: str) -> str:
    """Where a file lands, e.g. /Volumes/ukpl/property/landing/monthly/pp-2026-11.csv."""
    return os.path.join(volume_root, kind, f"pp-{release}.csv")


def download(url: str, dest: str, timeout: int = 300) -> None:
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + ".part"
    with urllib.request.urlopen(url, timeout=timeout) as resp, open(tmp, "wb") as out:
        shutil.copyfileobj(resp, out, length=1 << 20)
    os.replace(tmp, dest)  # only a complete file ever appears at dest


def land(url: str, volume_root: str, kind: str, release: str | None = None) -> LandedFile:
    release = release or date.today().strftime("%Y-%m")
    dest = landing_path(volume_root, kind, release)
    if not os.path.exists(dest):
        download(url, dest)
    return LandedFile(path=dest, sha256=sha256_of(dest), source_url=url, release=release)
