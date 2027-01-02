#!/usr/bin/env python3
"""
CodePulse CI/CD Review Hook (headless CLI).

Scans a project folder or ZIP archive using CodePulse's local scanners and enforces
the configured Quality Gate policy. Exits 0 on pass, 1 on gate failure, 2 on error.

Usage:
    python codepulse_ci.py --path .
    python codepulse_ci.py --path ./app.zip --json report.json
    python codepulse_ci.py --path . --max-errors 0 --block-secrets --min-score 80
"""
import argparse
import io
import json
import sys
import zipfile
from pathlib import Path

_ROOT = Path(__file__).resolve().parent.parent
for _p in (str(_ROOT), str(_ROOT / "backend")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from fastapi import HTTPException

import policies
from review import inspect_zip

SKIP_DIRS = {".git", "node_modules", ".venv", ".tools", "__pycache__", "dist", "build", ".next"}
SKIP_EXTS = {".zip", ".tar", ".gz", ".7z", ".rar", ".exe", ".dll", ".pyc", ".so", ".dylib", ".bin"}


def build_zip(target: Path) -> bytes:
    if target.is_file() and target.suffix.lower() == ".zip":
        if target.stat().st_size > 500 * 1024 * 1024:
            raise ValueError("ZIP exceeds 500 MiB.")
        return target.read_bytes()
    if not target.is_dir():
        raise ValueError(f"Path not found or unsupported: {target}")
    buf = io.BytesIO()
    count = 0
    total = 0
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(target.rglob("*")):
            if any(part in SKIP_DIRS for part in file_path.relative_to(target).parts):
                continue
            if file_path.is_symlink() or (hasattr(file_path,"is_junction") and file_path.is_junction()):
                raise ValueError("Linked paths are unsupported. Choose a directory without links.")
            if not file_path.is_file():
                continue
            if file_path.suffix.lower() in SKIP_EXTS:
                continue
            size = file_path.stat().st_size
            if size > 5 * 1024 * 1024 or total + size > 1024 * 1024 * 1024 or count >= 25000:
                raise ValueError("Incomplete input. Split the directory into smaller scans (25,000 files, 5 MiB per file, 1 GiB total).")
            rel = file_path.relative_to(target).as_posix()
            zf.writestr(rel, file_path.read_bytes())
            total += size
            count += 1
    if count == 0:
        raise ValueError("No eligible source files found to scan.")
    return buf.getvalue()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="CodePulse headless CI/CD quality gate runner")
    parser.add_argument("--path", default=".", help="Project directory or ZIP archive to scan")
    parser.add_argument("--json", dest="json_out", help="Write full JSON report (without raw source) to file")
    parser.add_argument("--block-secrets", action="store_true", default=None, help="Fail if possible secrets are found")
    parser.add_argument("--max-critical", type=int, default=None)
    parser.add_argument("--max-high", type=int, default=None)
    parser.add_argument("--max-errors", type=int, default=None)
    parser.add_argument("--min-score", type=int, default=None)
    args = parser.parse_args(argv)

    try:
        archive = build_zip(Path(args.path).resolve())
        result = inspect_zip(archive)
        if any("exceeds" in item["reason"] for item in result.get("excluded",[])):
            result["partial"]=True
            result.setdefault("errors",{})["Coverage"]="Oversized files were skipped."
    except HTTPException as exc:
        print(f"CodePulse CI error: {exc.detail}", file=sys.stderr)
        return 2
    except Exception as exc:
        print(f"CodePulse CI error: {exc}", file=sys.stderr)
        return 2

    saved = policies.get_gate_policy()
    policy = policies.QualityGatePolicy(
        blockOnSecrets=saved.blockOnSecrets if args.block_secrets is None else args.block_secrets,
        maxCritical=saved.maxCritical if args.max_critical is None else args.max_critical,
        maxHigh=saved.maxHigh if args.max_high is None else args.max_high,
        maxErrors=saved.maxErrors if args.max_errors is None else args.max_errors,
        minScore=saved.minScore if args.min_score is None else args.min_score,
    )
    gate = policies.evaluate_gate(result, policy)

    print("=" * 60)
    print(f"CodePulse CI Review — Status: {gate['status'].upper()}")
    print("=" * 60)
    print(f"Files linted : {result['scanned']} / {result['files']} (skipped {result['skipped']})")
    print(f"Clean score  : {gate['score']}%")
    print(f"Findings     : {len(result['findings'])} total "
          f"(Secrets: {gate['secrets']}, Critical: {gate['critical']}, High: {gate['high']}, Error: {gate['errors']})")
    if gate["reasons"]:
        print("\nGate failures:")
        for reason in gate["reasons"]:
            print(f"  - {reason}")
    print("=" * 60)

    if args.json_out:
        safe = {k: v for k, v in result.items() if k not in ("previews", "sourceFiles")}
        safe["qualityGate"] = gate
        Path(args.json_out).write_text(json.dumps(safe, indent=2), encoding="utf-8")
        print(f"Saved JSON report to {args.json_out}")

    return 0 if gate["status"] == "Passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
