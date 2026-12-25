from __future__ import annotations

import ast
from collections import Counter
import io
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import tempfile
import time
from typing import Any
from urllib.parse import urlsplit
import zipfile

MAX_UPLOAD = 20 * 1024 * 1024
MAX_SOURCE = 100 * 1024
MAX_FILES = 50
MAX_TREE = 64 * 1024 * 1024

SKIP = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "env",
    "dist",
    "build",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".tox",
    "site-packages",
    ".eggs",
}

AUX_DIRS = {
    "scripts",
    "script",
    "tests",
    "test",
    "testing",
    "docs",
    "doc",
    "examples",
    "example",
    "demos",
    "demo",
    "benchmarks",
    "benchmark",
    "migrations",
    "alembic",
    "tools",
}

OWNER_SEGMENT = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})")
REPO_SEGMENT = re.compile(r"[A-Za-z0-9._-]{1,100}")
ALLOWED_SUBPATHS = {"tree", "blob", "commits", "commit", "src"}

# Canonical mapping from imported root package -> display tech stack label
IMPORT_STACK_MAP: dict[str, str] = {
    "fastapi": "FastAPI",
    "starlette": "Starlette",
    "flask": "Flask",
    "django": "Django",
    "tornado": "Tornado",
    "aiohttp": "aiohttp",
    "uvicorn": "Uvicorn",
    "grpc": "gRPC",
    "websockets": "WebSockets",
    "pydantic": "Pydantic",
    "sqlalchemy": "SQLAlchemy",
    "asyncpg": "PostgreSQL",
    "psycopg": "PostgreSQL",
    "psycopg2": "PostgreSQL",
    "pgvector": "pgvector",
    "alembic": "Alembic",
    "sqlite3": "SQLite",
    "aiosqlite": "SQLite",
    "pymysql": "MySQL",
    "aiomysql": "MySQL",
    "redis": "Redis",
    "aioredis": "Redis",
    "pymongo": "MongoDB",
    "motor": "MongoDB",
    "clickhouse_connect": "ClickHouse",
    "clickhouse_driver": "ClickHouse",
    "elasticsearch": "Elasticsearch",
    "kafka": "Kafka",
    "aiokafka": "Kafka",
    "confluent_kafka": "Kafka",
    "celery": "Celery",
    "arq": "ARQ",
    "openai": "OpenAI SDK",
    "anthropic": "Anthropic SDK",
    "langchain": "LangChain",
    "langchain_core": "LangChain",
    "langgraph": "LangGraph",
    "llama_index": "LlamaIndex",
    "tiktoken": "Tiktoken",
    "faiss": "FAISS",
    "chromadb": "Chroma",
    "qdrant_client": "Qdrant",
    "pymilvus": "Milvus",
    "torch": "PyTorch",
    "tensorflow": "TensorFlow",
    "transformers": "Transformers",
    "sklearn": "Scikit-learn",
    "numpy": "NumPy",
    "pandas": "Pandas",
    "scipy": "SciPy",
    "cv2": "OpenCV",
    "httpx": "HTTPX",
    "requests": "Requests",
    "jwt": "JWT",
    "jose": "JWT",
    "argon2": "Argon2",
    "bcrypt": "Bcrypt",
    "passlib": "Passlib",
    "pdfplumber": "PDF 解析",
    "pymupdf": "PyMuPDF",
    "fitz": "PyMuPDF",
    "click": "Click CLI",
    "typer": "Typer CLI",
    "pytest": "Pytest",
}

STACK_SYNONYMS: dict[str, set[str]] = {
    "python": {"python", "py"},
    "postgresql": {"postgres", "postgresql", "asyncpg", "psycopg", "psycopg2", "pg", "pgvector"},
    "sqlite": {"sqlite", "sqlite3", "aiosqlite"},
    "mysql": {"mysql", "pymysql", "aiomysql"},
    "redis": {"redis", "aioredis"},
    "mongodb": {"mongodb", "mongo", "pymongo", "motor"},
    "openai sdk": {"openai", "openai sdk"},
    "fastapi": {"fastapi"},
    "starlette": {"starlette"},
    "jwt": {"jwt", "pyjwt", "jose", "python-jose"},
    "scikit-learn": {"scikit-learn", "sklearn"},
    "opencv": {"opencv", "cv2"},
    "pymupdf": {"pymupdf", "fitz"},
    "click cli": {"click", "click cli"},
    "typer cli": {"typer", "typer cli"},
}

ROLE_LABELS = {
    0: "接口/路由",
    1: "模型/契约",
    2: "核心业务",
    3: "数据/存储",
    4: "业务模块",
    5: "包入口",
}


class ScanError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def github_url(value: str) -> str:
    """Validate and normalize a public GitHub HTTPS URL (tolerating /tree/<branch> paste)."""
    if not isinstance(value, str):
        raise ScanError("INVALID_URL", "请输入公开的 GitHub HTTPS 仓库地址")
    try:
        parsed = urlsplit(value.strip())
        if (
            parsed.scheme != "https"
            or (parsed.hostname or "").lower() != "github.com"
            or parsed.username
            or parsed.password
            or parsed.port not in (None, 443)
        ):
            raise ValueError()
        parts = [p for p in parsed.path.strip("/").split("/") if p]
        if len(parts) < 2:
            raise ValueError()
        if len(parts) > 2 and parts[2] not in ALLOWED_SUBPATHS:
            raise ValueError()
        owner = parts[0]
        name = parts[1].removesuffix(".git")
        if (
            not OWNER_SEGMENT.fullmatch(owner)
            or not REPO_SEGMENT.fullmatch(name)
            or name in {".", ".."}
            or name.startswith("-")
        ):
            raise ValueError()
    except ValueError:
        raise ScanError(
            "INVALID_URL",
            "请输入公开的 GitHub HTTPS 仓库地址（如 https://github.com/owner/repo）",
        ) from None
    return f"https://github.com/{owner.lower()}/{name.lower()}"


def is_valid_zip_bytes(data: bytes) -> bool:
    if len(data) < 22 or not data.startswith((b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")):
        return False
    return zipfile.is_zipfile(io.BytesIO(data))


def zip_label(filename: str) -> str:
    raw_base = (filename or "").replace("\\", "/").rsplit("/", 1)[-1].strip()
    cleaned = re.sub(r"[^\w.\u4e00-\u9fff-]", "_", raw_base)[:120].strip("._")
    if not cleaned:
        cleaned = "project.zip"
    elif not cleaned.lower().endswith(".zip"):
        cleaned = f"{cleaned}.zip"
    return f"zip://{cleaned}"


def upload_path(repo_id) -> Path:
    root = Path(os.getenv("MERIDIAN_SCAN_DIR", ".tmp/meridian-uploads")).resolve()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    return root / f"{repo_id}.zip"


def _is_aux_path(rel_posix: str) -> bool:
    p = PurePosixPath(rel_posix)
    lowered_parts = [part.lower() for part in p.parts[:-1]]
    if any(part in AUX_DIRS for part in lowered_parts):
        return True
    stem = p.stem.lower()
    if stem == "conftest" or stem.startswith("test_") or stem.endswith("_test"):
        return True
    if stem in {"setup", "manage"} and len(p.parts) == 1:
        return True
    return False


def classify_tier(rel_posix: str) -> int:
    """Classify Python file tier per 01_architecture_and_phases: prioritize routes, models, services."""
    p = PurePosixPath(rel_posix)
    if p.name == "__init__.py":
        return 5
    tokens = set(re.split(r"[/._-]+", rel_posix.lower()))
    if tokens & {"route", "routes", "router", "routers", "api", "views", "view", "endpoints", "endpoint", "controller", "controllers", "handler", "handlers", "main", "app", "server"}:
        return 0
    if tokens & {"model", "models", "schema", "schemas", "dto", "dtos", "entity", "entities", "domain", "types", "orm"}:
        return 1
    if tokens & {"service", "services", "agent", "agents", "engine", "worker", "workers", "workflow", "pipeline", "core", "auth", "security", "llm", "rag", "retriever", "companion"}:
        return 2
    if tokens & {"repo", "repos", "repository", "repositories", "storage", "store", "db", "database", "dao", "cache", "index", "chunk", "chunker"}:
        return 3
    return 4


def _rank_key(rel_posix: str) -> tuple[int, int, str]:
    p = PurePosixPath(rel_posix)
    return (classify_tier(rel_posix), len(p.parts), rel_posix)


def _extract_file_fact(rel_posix: str, data: bytes) -> dict[str, Any] | None:
    """Parse Python AST and extract ONLY public symbols and canonical tech stack tags."""
    try:
        tree = ast.parse(data)
    except (SyntaxError, ValueError, RecursionError):
        return None

    public_symbols: list[str] = []
    public_targets: list[str] = []
    imported_roots: set[str] = set()
    has_executable_stmt = False

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root_pkg = alias.name.split(".", 1)[0].lower()
                if root_pkg and not root_pkg.startswith("_"):
                    imported_roots.add(root_pkg)
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            root_pkg = node.module.split(".", 1)[0].lower()
            if root_pkg and not root_pkg.startswith("_"):
                imported_roots.add(root_pkg)

    for stmt in tree.body:
        if isinstance(stmt, ast.Expr) and isinstance(getattr(stmt, "value", None), ast.Constant):
            continue  # module docstring
        if isinstance(stmt, ast.Pass):
            continue
        has_executable_stmt = True

        if isinstance(stmt, ast.ClassDef):
            if not stmt.name.startswith("_"):
                public_symbols.append(stmt.name)
        elif isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)):
            if not stmt.name.startswith("_"):
                public_symbols.append(stmt.name)
        elif isinstance(stmt, (ast.Assign, ast.AnnAssign)):
            targets = stmt.targets if isinstance(stmt, ast.Assign) else [stmt.target]
            for tgt in targets:
                if isinstance(tgt, ast.Name) and not tgt.id.startswith("_") and not tgt.id.isupper():
                    if tgt.id in {"app", "router", "api", "cli", "urlpatterns", "graph", "agent"}:
                        public_targets.append(tgt.id)

    # Deduplicate preserving order
    symbols = list(dict.fromkeys(public_symbols or public_targets))[:20]
    is_init = PurePosixPath(rel_posix).name == "__init__.py"

    # Skip empty __init__.py or empty boilerplate files with no public symbols
    if is_init and not symbols:
        return None
    if not symbols:
        if not has_executable_stmt:
            return None
        # File only had private functions or script body: skip if __init__, otherwise mark module entry
        symbols = ["模块入口"]

    detected_labels: list[str] = []
    skill_tags: set[str] = {"python"}
    for pkg in sorted(imported_roots):
        if pkg in IMPORT_STACK_MAP:
            label = IMPORT_STACK_MAP[pkg]
            if label not in detected_labels:
                detected_labels.append(label)
            skill_tags.add(pkg)
            skill_tags.add(label.lower())

    tier = classify_tier(rel_posix)
    return {
        "path": rel_posix,
        "role": ROLE_LABELS[tier],
        "symbols": symbols,
        "stack": detected_labels,
        "tags": sorted(skill_tags),
    }


def _collect_zip_candidates(path: Path) -> list[tuple[str, bytes]]:
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        if len(entries) > 5000 or sum(item.file_size for item in entries) > MAX_TREE:
            raise ScanError("ZIP_LIMIT", "ZIP 超过允许的文件数或解压体积")
        raw_entries: list[tuple[str, zipfile.ZipInfo]] = []
        for item in entries:
            name = PurePosixPath(item.filename.replace("\\", "/"))
            if (
                name.is_absolute()
                or ".." in name.parts
                or ":" in item.filename
                or ((item.external_attr >> 16) & 0o170000 == 0o120000)
            ):
                raise ScanError("ZIP_PATH", "ZIP 包含不支持的路径或链接")
            if (
                not item.is_dir()
                and name.suffix == ".py"
                and not SKIP.intersection(name.parts)
                and item.file_size <= MAX_SOURCE
            ):
                raw_entries.append((name.as_posix(), item))

        loaded: list[tuple[str, bytes]] = []
        # Read candidate .py files (bounded safely)
        for rel_name, info in raw_entries:
            with archive.open(info) as source:
                data = source.read(MAX_SOURCE + 1)
                if len(data) > MAX_SOURCE:
                    raise ScanError("ZIP_LIMIT", "ZIP 源文件超过读取上限")
                loaded.append((rel_name, data))
        return loaded


def tree_size(root: Path) -> int:
    total = 0
    for folder, _, files in os.walk(root):
        for name in files:
            path = Path(folder, name)
            try:
                total += path.lstat().st_size
            except FileNotFoundError:
                continue
            if total > MAX_TREE:
                raise ScanError("REPO_LIMIT", "仓库超过允许的下载体积")
    return total


def _collect_github_candidates(url: str) -> list[tuple[str, bytes]]:
    url = github_url(url)
    with tempfile.TemporaryDirectory(prefix="meridian-scan-") as directory:
        root = Path(directory) / "checkout"
        env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
        env.update(
            GIT_TERMINAL_PROMPT="0",
            GCM_INTERACTIVE="never",
            GIT_CONFIG_NOSYSTEM="1",
            GIT_CONFIG_GLOBAL=os.devnull,
        )
        command = [
            "git",
            "-c",
            "credential.helper=",
            "-c",
            "protocol.allow=never",
            "-c",
            "protocol.https.allow=always",
            "-c",
            "core.hooksPath=/dev/null",
            "clone",
            "--depth",
            "1",
            "--single-branch",
            "--no-tags",
            "--no-recurse-submodules",
            "--",
            url,
            str(root),
        ]
        with subprocess.Popen(
            command,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
        ) as process:
            try:
                deadline = time.monotonic() + 25
                while process.poll() is None:
                    if time.monotonic() >= deadline:
                        raise ScanError("CLONE_TIMEOUT", "仓库下载超时，请稍后重试或改传 ZIP")
                    tree_size(root)
                    time.sleep(0.15)
                if process.returncode:
                    raise ScanError("CLONE_FAILED", "无法读取仓库，请确认仓库公开且地址有效")
                tree_size(root)
            finally:
                if process.poll() is None:
                    if os.name == "nt":
                        subprocess.run(
                            ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                            stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL,
                            timeout=5,
                            check=False,
                        )
                    if process.poll() is None:
                        process.kill()
                process.wait(timeout=5)

        loaded: list[tuple[str, bytes]] = []
        for folder, dirs, files in os.walk(root):
            dirs[:] = sorted(
                d for d in dirs if d not in SKIP and not Path(folder, d).is_symlink()
            )
            for name in sorted(files):
                path = Path(folder, name)
                if path.suffix != ".py" or path.is_symlink():
                    continue
                try:
                    size = path.stat().st_size
                except OSError:
                    continue
                if size > MAX_SOURCE:
                    continue
                loaded.append((path.relative_to(root).as_posix(), path.read_bytes()))
        return loaded


def _parse_ranked_files(candidates: list[tuple[str, bytes]]) -> tuple[list[dict[str, Any]], bool]:
    """Parse ranked files up to MAX_FILES; returns (facts, saw_any_python_file)."""
    seen = len(candidates) > 0
    facts: list[dict[str, Any]] = []
    for rel_name, data in sorted(candidates, key=lambda item: _rank_key(item[0])):
        fact = _extract_file_fact(rel_name, data)
        if fact is not None:
            facts.append(fact)
            if len(facts) >= MAX_FILES:
                break
    return facts, seen


def scan(repo_id, source_type: str, source: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Static Python AST scan returning (ast_skeleton_facts, metadata_flags)."""
    all_files = (
        _collect_github_candidates(source)
        if source_type == "GITHUB_URL"
        else _collect_zip_candidates(upload_path(repo_id))
    )
    if not all_files:
        raise ScanError("NO_PYTHON_FILES", "未找到可解析的 Python 源码，手填项目经历仍可正常使用")

    core_files = [item for item in all_files if not _is_aux_path(item[0])]
    aux_files = [item for item in all_files if _is_aux_path(item[0])]

    facts, _ = _parse_ranked_files(core_files)
    skipped_aux = len(aux_files)

    # Fallback: if repo placed all executable Python code under scripts/ or root tests, scan aux_files
    if not facts and aux_files:
        facts, _ = _parse_ranked_files(aux_files)
        skipped_aux = 0

    if not facts:
        raise ScanError("PYTHON_PARSE_FAILED", "未找到可解析的有效 Python 模块（仅空文件或语法错误），手填项目经历仍可正常使用")

    meta_flags: list[dict[str, Any]] = []
    if skipped_aux > 0:
        meta_flags.append({"code": "AUX_SKIPPED", "skipped_aux_count": skipped_aux})
    return facts, meta_flags


def _detect_primary_dir(paths: list[str]) -> str:
    if not paths:
        return "根目录"
    dir_counts: Counter[str] = Counter()
    for rel in paths:
        parts = PurePosixPath(rel).parts[:-1]
        if not parts:
            dir_counts["根目录"] += 1
        elif parts[0] in {"src", "app", "backend"} and len(parts) >= 2:
            dir_counts[f"{parts[0]}/{parts[1]}"] += 1
        else:
            dir_counts[parts[0]] += 1
    top_dir, _ = dir_counts.most_common(1)[0]
    return top_dir


def _match_claimed_tech(claimed: str, import_evidence: set[str]) -> bool:
    """Verify claimed project tech strictly against AST-imported packages and explicit aliases."""
    norm = claimed.strip().lower()
    if not norm:
        return False
    if norm in import_evidence:
        return True
    for key, aliases in STACK_SYNONYMS.items():
        if norm == key or norm in aliases:
            if key in import_evidence or bool(aliases & import_evidence):
                return True
    return False


def build_scan_summary(
    ast_skeleton: list[dict[str, Any]],
    project_tech_stack: list[str] | None = None,
    code_red_flags: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Build a 3-second human-verifiable summary card from raw ast_skeleton without LLM calls."""
    # Filter out legacy aux paths & private symbols even on pre-existing DB rows
    core_facts = [f for f in ast_skeleton if not _is_aux_path(f.get("path", ""))]
    working_facts = core_facts if core_facts else list(ast_skeleton)

    skipped_aux = max(0, len(ast_skeleton) - len(working_facts))
    for item in code_red_flags or []:
        if isinstance(item, dict) and item.get("code") == "AUX_SKIPPED":
            skipped_aux = max(skipped_aux, int(item.get("skipped_aux_count") or 0))

    paths = [f.get("path", "") for f in working_facts if f.get("path")]
    primary_dir = _detect_primary_dir(paths)

    detected_stack: list[str] = ["Python"] if working_facts else []
    import_evidence: set[str] = {"python"} if working_facts else set()

    for fact in working_facts:
        for label in fact.get("stack") or []:
            if label not in detected_stack:
                detected_stack.append(label)
            import_evidence.add(label.lower())
        for tag in fact.get("tags") or []:
            import_evidence.add(str(tag).lower())

    verified_stack: list[str] = []
    unverified_stack: list[str] = []
    for tech in project_tech_stack or []:
        if _match_claimed_tech(tech, import_evidence):
            verified_stack.append(tech)
        else:
            unverified_stack.append(tech)

    # Pick up to 5 representative core modules prioritized across architectural tiers
    ranked = sorted(
        working_facts,
        key=lambda f: (
            classify_tier(f.get("path", "")),
            -len([s for s in (f.get("symbols") or []) if not str(s).startswith("_") and s != "模块入口"]),
            f.get("path", ""),
        ),
    )

    top_modules: list[dict[str, Any]] = []
    prefix = "" if primary_dir == "根目录" else primary_dir.rstrip("/") + "/"
    for fact in ranked:
        rel_path = fact.get("path", "")
        public_syms = [
            str(s)
            for s in (fact.get("symbols") or [])
            if not str(s).startswith("_") and str(s) != "模块入口"
        ]
        if not public_syms and len(ranked) > len(top_modules) + 1:
            continue
        display_name = rel_path[len(prefix):] if prefix and rel_path.startswith(prefix) else rel_path
        role = fact.get("role") or ROLE_LABELS[classify_tier(rel_path)]
        top_modules.append(
            {
                "path": rel_path,
                "display_name": display_name,
                "role": role,
                "highlights": (public_syms or ["模块入口"])[:4],
            }
        )
        if len(top_modules) >= 5:
            break

    return {
        "primary_dir": primary_dir,
        "core_file_count": len(working_facts),
        "skipped_aux_count": skipped_aux,
        "detected_stack": detected_stack[:10],
        "verified_stack": verified_stack,
        "unverified_stack": unverified_stack,
        "top_modules": top_modules,
    }
