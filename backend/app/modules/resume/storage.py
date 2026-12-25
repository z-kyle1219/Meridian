import os
from pathlib import Path

from ...core.config import load_env


def path(version_id):
    load_env()
    return Path(os.getenv("MERIDIAN_RESUME_DIR", ".tmp/meridian-resumes")).resolve() / f"{version_id}.pdf"


def write(version_id, pdf):
    target = path(version_id)
    target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temporary = target.with_suffix(".tmp")
    try:
        temporary.write_bytes(pdf)
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)


def read(version_id):
    return path(version_id).read_bytes()
