import io
from connections import connections
import asyncio
from fastapi.responses import StreamingResponse
import hashlib
from datetime import datetime, timezone
from importlib.metadata import version, PackageNotFoundError
from functools import lru_cache
from collections import Counter
import json
import re
import stat
import subprocess
import sys
import shutil
import os
import tempfile
from history import history, projects
from privacy import audit
from dependency_checks import dependency_checks, inventory
import time
import zipfile
import zlib
from pathlib import Path

from fastapi import HTTPException, Request
from starlette.concurrency import run_in_threadpool

MB = 1024**2
RUFF = Path(sys.executable).with_name("ruff.exe" if sys.platform == "win32" else "ruff")
_ROOT = Path(__file__).resolve().parent.parent
_SCRIPTS = _ROOT / "scripts"
_LINT_MJS = str(_SCRIPTS / "lint.mjs")
_QUALITY_YML = str(_SCRIPTS / "quality.yml")


async def review(request: Request, project_id:int | None=None):
    if project_id is not None and not any(p["id"]==project_id for p in await run_in_threadpool(projects)):
        raise HTTPException(404,"Project not found.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > 50 * MB:
            raise HTTPException(413, "ZIP exceeds 50 MiB.")
        body.extend(chunk)
    if request.headers.get("accept") == "application/x-ndjson":
        return StreamingResponse(events(body,project_id),media_type="application/x-ndjson",headers={"Cache-Control":"no-store"})
    try:
        result = await run_in_threadpool(inspect_zip, body)
        await run_in_threadpool(history, result, hashlib.sha256(body).hexdigest(),project_id)
        audit("Scan","Incomplete" if result["partial"] else "Success")
        return result
    except (zipfile.BadZipFile, ValueError, EOFError, NotImplementedError, zlib.error):
        raise HTTPException(422, "Invalid or unsupported ZIP file.") from None


async def events(body,project_id):
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()
    def progress(step, counts=None):
        snapshot = {k:list(v) for k,v in (counts or {}).items()}
        loop.call_soon_threadsafe(queue.put_nowait,dict(step=step,counts=snapshot))
    async def run():
        try:
            result = await run_in_threadpool(inspect_zip,body,progress)
            await run_in_threadpool(history,result,hashlib.sha256(body).hexdigest(),project_id)
            audit("Scan","Incomplete" if result["partial"] else "Success")
            await queue.put(dict(result=result))
        except HTTPException as exc:
            audit("Scan","Failed")
            await queue.put(dict(error=exc.detail))
        except (zipfile.BadZipFile,ValueError,EOFError,NotImplementedError,zlib.error):
            audit("Scan","Failed")
            await queue.put(dict(error="Invalid or unsupported ZIP file."))
        except Exception:
            audit("Scan","Failed")
            await queue.put(dict(error="Review failed. Check the local scanner installation and storage."))
    task = asyncio.create_task(run())
    try:
        while True:
            event = await queue.get()
            yield json.dumps(event)+"\n"
            if "step" not in event:
                break
    finally:
        await task


def source_previews(findings, texts, blocked, checked):
    cache = {}
    previews = []
    for finding in findings:
        name, line = finding["file"], finding.get("line")
        if not checked or name in blocked:
            previews.append({"hidden": "Source hidden because a possible secret was detected in this file."
                             if name in blocked else "Source hidden because secret detection did not finish."})
            continue
        if name not in cache:
            cache[name] = texts[name].decode("utf-8-sig",errors="replace").replace("\r\n","\n").replace("\r","\n").split("\n")
        lines = cache[name]
        if not isinstance(line,int) or not 1 <= line <= len(lines):
            previews.append({"hidden":"No matching source line was reported."})
            continue
        start = max(1,line-2)
        previews.append({"start":start,"lines":[s[:500]+("…" if len(s)>500 else "")
                                               for s in lines[start-1:line+2]]})
    return previews


TECH_NAMES = {
    "react":"React", "react-dom":"React", "next":"Next.js", "vue":"Vue",
    "@angular/core":"Angular", "svelte":"Svelte", "tailwindcss":"Tailwind CSS",
    "express":"Express", "fastify":"Fastify", "@nestjs/core":"NestJS",
    "node:http":"Node.js", "http":"Node.js", "koa":"Koa",
    "fastapi":"FastAPI", "django":"Django", "flask":"Flask", "starlette":"Starlette",
    "sqlite3":"SQLite", "sqlalchemy":"SQLAlchemy", "psycopg":"PostgreSQL",
    "psycopg2":"PostgreSQL", "pg":"PostgreSQL", "mysql2":"MySQL",
    "pymongo":"MongoDB", "mongoose":"Mongoose", "@prisma/client":"Prisma",
    "pytest":"pytest", "vitest":"Vitest", "jest":"Jest", "vite":"Vite",
}


def detect_tech(name, data):
    # Keep only recognized names. Never load project modules or execute scripts.
    suffix = Path(name).suffix.lower()
    source = data.decode("utf-8-sig", errors="replace")
    if suffix == ".py":
        modules = re.findall(r"(?m)^[ \t]*(?:from|import)[ \t]+(\w+)", source)
        ignored = {"http", "express", "react", "vue", "next", "pg"}
    elif suffix in {".js",".jsx",".ts",".tsx",".mjs",".cjs",".vue",".svelte",".css"}:
        modules = re.findall(r"""(?m)^[ \t]*(?:(?:import|export)\b[^\n;]{0,300}?\bfrom\s+|@?import\s+|(?:const|let|var)[^;\n]{1,150}=\s*require\(\s*)['"]([^'"\n]+)['"]""", source)
        modules = ["/".join(m.split("/")[:2 if m.startswith("@") else 1]) for m in modules]
        ignored = {"django", "fastapi", "flask", "starlette", "pytest"}
    else:
        return []
    return sorted({TECH_NAMES[m] for m in modules if m in TECH_NAMES and m not in ignored})


def readable_sources(texts, alerts, counts):
    if counts["Gitleaks"][0] != len(texts):
        return {}
    blocked = {a["file"] for a in alerts}
    allowed = {".md",".mdx",".txt",".py",".js",".jsx",".ts",".tsx",".mjs",".cjs",".html",".css",".scss",".vue",".svelte",".sql",".java",".go",".rs",".rb",".php",".cs"}
    return {n:d.decode("utf-8-sig",errors="replace") for n,d in texts.items()
            if n not in blocked and Path(n).suffix.lower() in allowed}


async def validate(request: Request):
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > 50 * MB:
            raise HTTPException(413, "ZIP exceeds 50 MiB.")
        body.extend(chunk)
    try:
        texts, scripts, sources, excluded, skipped, entries, total = await run_in_threadpool(unpack_zip, body)
        return dict(
            valid=True,
            entries=entries,
            scannable=len(sources) + len(scripts),
            skipped=skipped,
            oversized=0,
            unpackedBytes=total,
        )
    except HTTPException:
        raise
    except (zipfile.BadZipFile, ValueError, EOFError, NotImplementedError, zlib.error):
        raise HTTPException(422, "Invalid or unsupported ZIP file.") from None


# Text accepted for project context is broader than the language lint scope.
SCRIPT_TYPES = {"js", "jsx", "ts", "tsx", "mjs", "cjs"}
TEXT_TYPES = SCRIPT_TYPES | set(
    "py html htm css scss vue svelte sql java go rs rb php cs "
    "json jsonc yaml yml toml ini cfg xml md mdx rst txt svg".split()
)
TEXT_NAMES = set(
    "readme license notice dockerfile makefile .gitignore .dockerignore "
    ".editorconfig .env.example yarn.lock pnpm-lock.yaml poetry.lock uv.lock "
    "pipfile pipfile.lock cargo.lock go.mod go.sum".split()
)


def unpack_zip(body):
    excluded = []
    texts = {}
    scripts = {}
    sources = {}
    seen = set()
    total = skipped = entries = 0
    if len(body) > 50 * MB:
        raise HTTPException(413, "ZIP exceeds 50 MiB.")
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        if len(archive.filelist) > 250:
            raise HTTPException(422, "Maximum 250 ZIP entries.")
        entries = len(archive.filelist)
        if sum(item.file_size for item in archive.filelist) > 200 * MB:
            raise HTTPException(422, "Limit 200 MiB unpacked.")
        files, directories = set(), set()
        for entry in archive.infolist():
            name = entry.orig_filename
            path = name.removesuffix("/")
            kind = stat.S_IFMT(entry.external_attr >> 16)
            if (re.search(r'[:\\\x00-\x1f]', name) or len(name) > 300
                    or any(part in ("", ".", "..") for part in path.split("/"))
                    or path.casefold() in seen or entry.flag_bits & 1
                    or kind not in (0, stat.S_IFREG, stat.S_IFDIR)
                    or entry.compress_type not in (0, 8)):
                raise HTTPException(422, "Unsafe path, duplicate, link or unsupported ZIP entry.")
            seen.add(path.casefold())
            total += entry.file_size
            parts = path.casefold().split("/")
            parents = {"/".join(parts[:i]) for i in range(1, len(parts))}
            if (parents & files or (not entry.is_dir() and path.casefold() in directories)
                    or any(part.endswith((" ", ".")) for part in parts)
                    or (kind == stat.S_IFDIR and not entry.is_dir())):
                raise HTTPException(422, "Conflicting or unsafe ZIP paths.")
            directories.update(parents)
            if entry.is_dir():
                if entry.file_size or kind == stat.S_IFREG:
                    raise HTTPException(422, "Invalid ZIP directory entry.")
                directories.add(path.casefold())
                continue
            files.add(path.casefold())
            if entry.file_size > 5 * MB:
                raise HTTPException(422, f"{name} exceeds 5 MiB. Remove or split this file.")
            ext = Path(name).suffix.lower().lstrip(".")
            if ext not in TEXT_TYPES and parts[-1] not in TEXT_NAMES:
                raise HTTPException(422, f"Unsupported file: {name}. Remove it and upload a source-only ZIP.")
            data = archive.read(entry)
            if data.startswith((b"MZ", b"\x7fELF", b"PK\x03\x04", b"%PDF-")) or re.search(rb"[\x00-\x08\x0e-\x1f]", data):
                raise HTTPException(422, f"Binary or nested content in {name}. Only text is allowed.")
            try:
                text = data.decode("utf-8-sig")
            except UnicodeDecodeError:
                raise HTTPException(422, f"Convert {name} to UTF-8 text.") from None
            texts[name] = data
            if ext in SCRIPT_TYPES:
                scripts[name] = [ext, text]
            elif ext == "py":
                sources[name] = data
            else:
                skipped += 1
                excluded.append({"file":name,"reason":"Outside language scope"})
    if not texts:
        raise HTTPException(422, "Include at least one text file.")
    return texts, scripts, sources, excluded, skipped, entries, total


def inspect_zip(body,progress=lambda *args: None):
    started_at=datetime.now(timezone.utc).isoformat()
    errors={}
    exits={}
    def run_tool(tool,command,data,timeout):
        try:
            proc=subprocess.run(command,input=data,capture_output=True,timeout=timeout,env=ENV)
            exits.setdefault(tool,[]).append(proc.returncode)
            if proc.returncode not in (0,1):
                errors[tool]=f"Exited with code {proc.returncode}. Check the scanner installation and rule configuration."
                return None
            result=json.loads(proc.stdout)
            if tool in ("Bandit","Semgrep"):
                if not isinstance(result,dict) or not isinstance(result.get("results"),list):
                    raise ValueError()
                if result.get("errors"):
                    errors[tool]="Some files could not be analyzed. Check syntax and supported file types."
            elif not isinstance(result,list):
                raise ValueError()
            return result
        except subprocess.TimeoutExpired:
            errors[tool]=f"Timed out after {timeout:g}s. Retry with fewer files."
        except OSError:
            errors[tool]="Could not start. Check installation and execution permissions."
        except ValueError:
            errors[tool]="The scanner returned an unreadable report. Check its version."
        return None
    texts, scripts, sources, excluded, skipped, _, _ = unpack_zip(body)
    findings = []
    progress("Ruff")
    started = time.monotonic()
    scanned = 0
    for name, data in sources.items():
        remaining = 30 - (time.monotonic() - started)
        if remaining <= 0 or len(findings) >= 200:
            errors["Ruff"]="Time budget reached." if remaining<=0 else "Finding limit reached."
            break
        result = run_tool("Ruff",
                [str(RUFF), "check", "--isolated", "--no-cache", "--select", "E4,E7,E9,F,C901",
                 "--output-format", "json", "--stdin-filename", "source.py", "-"],
                data,min(remaining,5))
        if result is None:
            break
        for item in result:
            findings.append(dict(file=name, line=item["location"]["row"],
                                 rule=item["code"], originalSeverity=item.get("severity"), message=item["message"]))
            if len(findings) > 200:
                break
        scanned += 1
    for finding in findings:
        finding["tool"] = "Ruff"
    counts = {"Ruff": [scanned,len(sources)], "ESLint":[0,len(scripts)], "Gitleaks":[0,len(texts)]}
    progress("ESLint",counts)
    if scripts:
        items = run_tool("ESLint",[NODE, _LINT_MJS], json.dumps(list(scripts.values())).encode(), 75)
        names = list(scripts)
        if items is not None:
            counts["ESLint"][0] = len(names) if len(items)<201 else items[-1]["index"]+1
            for item in items:
                findings.append(dict(tool="ESLint",file=names[item.pop("index")],**item))
    alerts = []
    progress("Gitleaks",counts)
    with tempfile.TemporaryDirectory() as folder:
        names = {}
        for index, (name, data) in enumerate(texts.items()):
            target = Path(folder) / f"unit{index}.txt"
            target.write_bytes(data)
            names[target.name] = name
        items = run_tool("Gitleaks",[LEAKS, "dir", "--redact", "--no-banner", "--report-format", "json",
                        "--report-path", "-", folder], b"", 45)
        if items is not None:
            counts["Gitleaks"][0] = len(texts)
            for item in items:
                alerts.append(dict(tool="Gitleaks",file=names[Path(item["File"]).name],
                                   line=item["StartLine"],rule=item["RuleID"],originalSeverity=item.get("Severity"),
                                   message="Possible secret · value hidden"))
    counts.update(Bandit=[0,len(sources)],Semgrep=[0,len(sources)+len(scripts)])
    progress("Bandit",counts)
    if sources or scripts:
        with tempfile.TemporaryDirectory() as folder:
            mapping = {}
            for index,name in enumerate([*sources,*scripts]):
                suffix = Path(name).suffix.lower()
                if suffix in (".mjs",".cjs"):
                    suffix = ".js"
                target = Path(folder) / f"unit{index}{suffix}"
                target.write_bytes(texts[name])
                mapping[target.name] = name
            if sources:
                report = run_tool("Bandit",[BANDIT,"-q","-t","B101","-f","json","-r",folder],b"",40)
                if report and not report.get("errors"):
                    counts["Bandit"][0] = len(sources)
                    for issue in report["results"]:
                        findings.append(dict(tool="Bandit",file=mapping[Path(issue["filename"]).name],
                            line=issue["line_number"],rule=issue["test_id"],originalSeverity=issue["issue_severity"],message=issue["issue_text"]))
            progress("Semgrep",counts)
            report = run_tool("Semgrep",[SEMGREP,"scan","--config",_QUALITY_YML,"--metrics=off",
                "--disable-version-check","--no-git-ignore","--json","--quiet","--jobs","1",folder],b"",60)
            if report:
                counts["Semgrep"][0] = len(report.get("paths",{}).get("scanned",[]))
                if report.get("errors"):
                    counts["Semgrep"][0] = 0
                for issue in report["results"]:
                    findings.append(dict(tool="Semgrep",file=mapping[Path(issue["path"]).name],
                        line=issue["start"]["line"],rule=issue["check_id"],originalSeverity=issue["extra"]["severity"],message=issue["extra"]["message"]))
    results = alerts + findings
    progress("Report",counts)
    for item in results:
        raw = item["originalSeverity"]
        item["severity"] = {2:"Error",1:"Warning"}.get(raw,str(raw).title() if raw else "Unrated")
        item["category"] = {"Gitleaks":"Secret detection","Bandit":"Security","Semgrep":"Logic"}.get(item["tool"],"Code quality")
    language_names = {"py":"Python","js":"JavaScript","jsx":"JavaScript (JSX)","ts":"TypeScript",
                      "tsx":"TypeScript (TSX)","mjs":"JavaScript","cjs":"JavaScript"}
    languages = Counter(language_names[Path(n).suffix.lower()[1:]] for n in [*sources,*scripts])
    for name,(completed,eligible) in counts.items():
        if completed<eligible:
            errors.setdefault(name,"Coverage incomplete. Review excluded files and scanner limits.")
    if len(results)>200:
        errors["Report"]="Only the first 200 findings are shown. Split this ZIP for full results."
    graph = connections(texts,NODE,ENV)
    return dict(graph=graph,startedAt=started_at,completedAt=datetime.now(timezone.utc).isoformat(),
                errors=errors,exitCodes=exits,excluded=excluded,tools=metadata(),
                limitations=["Static checks only. No project execution.","Limited rules can miss issues or flag safe code.",
                             "Gitleaks checks text snapshots without Git history.","At most 200 findings per report."],
                inventory=inventory(texts,alerts,counts),dependencies=dependency_checks(texts),sourceFiles=readable_sources(texts,alerts,counts),
                technologies={n:tags for n,d in texts.items() if (tags:=detect_tech(n,d))},
                fileList=sorted([*sources,*scripts,*(x["file"] for x in excluded)]),
                languages=languages,scanned=scanned+counts["ESLint"][0], skipped=skipped, files=len(sources)+len(scripts),
                counts=counts, partial=bool(errors),
                previews=source_previews(results[:200],texts,{a["file"] for a in alerts},
                                         counts["Gitleaks"][0]==len(texts)),
                findings=results[:200])


NODE = shutil.which("node") or ".tools/node-v22.22.0-win-x64/node.exe"
def executable(name):
    return str(Path(sys.executable).with_name(name+(".exe" if sys.platform=="win32" else "")))
BANDIT = executable("bandit")
SEMGREP = executable("semgrep")
ENV = {k:v for k,v in os.environ.items() if k.upper() in {
    "SYSTEMROOT","TEMP","TMP","PATH","USERPROFILE","LOCALAPPDATA","APPDATA","HOME","WINDIR","COMSPEC"}}
ENV.update(SEMGREP_SEND_METRICS="off",SEMGREP_ENABLE_VERSION_CHECK="0",PYTHONUTF8="1")
ENV["PATH"]=str(Path(sys.executable).parent)+os.pathsep+ENV.get("PATH","")
LEAKS = shutil.which("gitleaks") or ".tools/gitleaks.exe"


@lru_cache(maxsize=1)
def metadata():
    rules={"Ruff":"E4, E7, E9, F, C901","Bandit":"B101",
           "Semgrep":"redundant-branch, redundant-js-branch",
           "ESLint":"complexity (10), no-debugger, no-unreachable, no-dupe-keys, no-constant-condition, eqeqeq, no-duplicate-imports",
           "Gitleaks":"Default rules, redacted directory scan"}
    info={}
    for name,policy in rules.items():
        try:
            if name=="ESLint":
                v=json.loads((_ROOT/"node_modules/eslint/package.json").read_text(encoding="utf8"))["version"]
            elif name=="Gitleaks":
                v=subprocess.check_output([LEAKS,"version"],env=ENV,timeout=10,text=True).strip()
            elif name=="CodePulse":
                v="1"
            else:
                v=version(name.lower())
        except (PackageNotFoundError,OSError,ValueError,KeyError,subprocess.SubprocessError):
            v="Unknown"
        info[name]={"version":v,"rules":policy}
    return info


def tools_status():
    checks = {
        "Bandit": ([BANDIT,"--version"],None),
        "Semgrep": ([SEMGREP,"--version"],None),
        "Ruff": ([str(RUFF),"--version"],None),
        "ESLint": ([NODE,_LINT_MJS],b'[["tsx","const x = <div/>;"]]'),
        "Gitleaks": ([LEAKS,"version"],None),
    }
    result = {}
    for name,(cmd,data) in checks.items():
        try:
            proc = subprocess.run(cmd,input=data,capture_output=True,timeout=45,env=ENV)
            result[name] = proc.returncode==0 and (not data or proc.stdout.strip()==b"[]")
        except (OSError, subprocess.TimeoutExpired):
            result[name] = False
    return result
