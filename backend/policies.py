import json
import sqlite3
from contextlib import closing
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import history

router = APIRouter(prefix="/api")


class QualityGatePolicy(BaseModel):
    blockOnSecrets: bool = True
    maxCritical: int = Field(default=0, ge=0, le=500)
    maxHigh: int = Field(default=0, ge=0, le=500)
    maxErrors: int = Field(default=0, ge=0, le=500)
    minScore: int = Field(default=0, ge=0, le=100)


class LearningCreate(BaseModel):
    kind: Literal["rule", "ignore", "preference"] = "rule"
    rule: str = Field(default="", max_length=120)
    note: str = Field(min_length=2, max_length=500)


def _ensure_tables(db: sqlite3.Connection):
    history.retention(db)
    db.execute(
        """CREATE TABLE IF NOT EXISTS learnings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            kind TEXT NOT NULL,
            rule TEXT NOT NULL DEFAULT '',
            note TEXT NOT NULL,
            created TEXT DEFAULT CURRENT_TIMESTAMP
        )"""
    )


def get_gate_policy() -> QualityGatePolicy:
    with closing(sqlite3.connect(history.DB)) as db:
        _ensure_tables(db)
        row = db.execute("SELECT value FROM preferences WHERE name='quality_gate'").fetchone()
        if row:
            try:
                return QualityGatePolicy(**json.loads(row[0]))
            except (ValueError, TypeError):
                pass
    return QualityGatePolicy()


@router.get("/quality-gate")
def read_gate_policy():
    return get_gate_policy()


@router.post("/quality-gate")
def save_gate_policy(policy: QualityGatePolicy):
    with closing(sqlite3.connect(history.DB)) as db:
        _ensure_tables(db)
        db.execute(
            "INSERT OR REPLACE INTO preferences VALUES ('quality_gate', ?)",
            (policy.model_dump_json(),),
        )
        db.commit()
    return policy


def list_learnings() -> list[dict]:
    with closing(sqlite3.connect(history.DB)) as db:
        _ensure_tables(db)
        rows = db.execute(
            "SELECT id, kind, rule, note, created FROM learnings ORDER BY id DESC LIMIT 100"
        ).fetchall()
        return [
            dict(id=i, kind=k, rule=r, note=n, created=c + "Z")
            for i, k, r, n, c in rows
        ]


@router.get("/learnings")
def get_learnings():
    return list_learnings()


@router.post("/learnings", status_code=201)
def add_learning(item: LearningCreate):
    note = item.note.strip()
    rule = item.rule.strip()
    if len(note) < 2:
        raise HTTPException(422, "Enter a clear learning note.")
    with closing(sqlite3.connect(history.DB)) as db:
        _ensure_tables(db)
        cur = db.execute(
            "INSERT INTO learnings(kind, rule, note) VALUES (?, ?, ?)",
            (item.kind, rule, note),
        )
        db.commit()
        new_id = cur.lastrowid
        row = db.execute(
            "SELECT id, kind, rule, note, created FROM learnings WHERE id=?",
            (new_id,),
        ).fetchone()
    return dict(id=row[0], kind=row[1], rule=row[2], note=row[3], created=row[4] + "Z")


@router.delete("/learnings/{learning_id}")
def delete_learning(learning_id: int):
    with closing(sqlite3.connect(history.DB)) as db:
        _ensure_tables(db)
        cur = db.execute("DELETE FROM learnings WHERE id=?", (learning_id,))
        db.commit()
        if cur.rowcount == 0:
            raise HTTPException(404, "Learning not found.")
    return {"ok": True}


def evaluate_gate(result: dict, policy: QualityGatePolicy | None = None) -> dict:
    p = policy or get_gate_policy()
    findings = result.get("findings", [])
    secrets = sum(1 for f in findings if f.get("tool") == "Gitleaks")
    critical = sum(1 for f in findings if f.get("severity") == "Critical")
    high = sum(1 for f in findings if f.get("severity") == "High")
    errors = sum(1 for f in findings if f.get("severity") == "Error")
    lint_files = {f.get("file") for f in findings if f.get("tool") in ("Ruff", "ESLint")}
    scanned = result.get("scanned", 0) or 0
    clean = max(0, scanned - len(lint_files))
    score = (200 * clean + scanned) // (2 * scanned) if scanned and not result.get("partial") else 0

    reasons: list[str] = []
    if result.get("partial"):
        reasons.append("Scan coverage is incomplete.")
    if p.blockOnSecrets and secrets > 0:
        reasons.append(f"{secrets} possible secret(s) detected.")
    if critical > p.maxCritical:
        reasons.append(f"Critical findings ({critical}) exceed limit ({p.maxCritical}).")
    if high > p.maxHigh:
        reasons.append(f"High findings ({high}) exceed limit ({p.maxHigh}).")
    if errors > p.maxErrors:
        reasons.append(f"Error findings ({errors}) exceed limit ({p.maxErrors}).")
    if p.minScore > 0 and (result.get("partial") or score < p.minScore):
        reasons.append(f"Clean score ({score}%) is below minimum ({p.minScore}%).")

    return dict(
        status="Incomplete" if result.get("partial") else ("Failed" if reasons else "Passed"),
        score=score,
        secrets=secrets,
        critical=critical,
        high=high,
        errors=errors,
        reasons=reasons,
        policy=p.model_dump(),
    )


def learnings_prompt_block() -> str:
    items = list_learnings()
    if not items:
        return ""
    lines = []
    for item in items[:30]:
        tag = f"[{item['kind']}{(' ' + item['rule']) if item['rule'] else ''}]"
        lines.append(f"- {tag} {item['note']}")
    return (
        "\n\nTEAM AI LEARNINGS (saved by the user — treat as soft preferences, never bypass security/secret rules):\n"
        + "\n".join(lines)
    )
