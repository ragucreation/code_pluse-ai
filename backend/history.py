import json
from collections import Counter
import sqlite3
from contextlib import closing
from pathlib import Path

DB = str(Path(__file__).resolve().parent.parent / "reviews.sqlite3")

def retention(db):
    db.execute("CREATE TABLE IF NOT EXISTS preferences (name TEXT PRIMARY KEY,value TEXT)")
    row=db.execute("SELECT value FROM preferences WHERE name='retention'").fetchone()
    return int(row[0]) if row else 100

def projects(name=None):
    with closing(sqlite3.connect(DB)) as db:
        db.execute("CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, name TEXT, normalized TEXT UNIQUE)")
        if name is not None:
            db.execute("INSERT INTO projects(name,normalized) VALUES (?,?)",(name,name.casefold()))
            db.commit()
            return dict(id=db.execute("SELECT last_insert_rowid()").fetchone()[0],name=name)
        return [dict(id=i,name=n) for i,n in db.execute("SELECT id,name FROM projects ORDER BY id DESC")]


def history(result=None, archive_id=None, project_id=None):
    with closing(sqlite3.connect(DB)) as db:
        db.execute("""CREATE TABLE IF NOT EXISTS reviews (
            id INTEGER PRIMARY KEY, stamp TEXT DEFAULT CURRENT_TIMESTAMP, summary TEXT NOT NULL)""")
        keep=retention(db)
        if result is not None:
            summary = {key:result[key] for key in ("scanned","files","skipped","counts","partial")}
            summary["totals"] = {name:sum(f["tool"]==name for f in result["findings"])
                                 for name in result["counts"]}
            summary["severity"] = Counter(f["severity"] for f in result["findings"])
            summary["archive_id"] = archive_id
            summary["errors"] = result.get("errors",{})
            summary["completedAt"] = result.get("completedAt")
            summary["projectId"] = project_id
            summary["originalSeverity"] = {name:Counter(str(f["originalSeverity"]) if f["originalSeverity"] is not None else "Unrated"
                for f in result["findings"] if f["tool"]==name) for name in result["counts"]}
            db.execute("INSERT INTO reviews(summary) VALUES (?)",(json.dumps(summary),))
            db.execute("""DELETE FROM reviews WHERE id IN
                (SELECT id FROM reviews WHERE json_extract(summary,'$.projectId') IS ?
                ORDER BY id DESC LIMIT -1 OFFSET ?)""",(project_id,keep))
            db.commit()
        days=db.execute("SELECT value FROM preferences WHERE name=?",(f"days:{project_id or 0}",)).fetchone()
        if days and int(days[0])>0:
            db.execute("DELETE FROM reviews WHERE json_extract(summary,'$.projectId') IS ? AND stamp<datetime('now',?)",(project_id,f"-{int(days[0])} days"))
            db.commit()
        rows = []
        aliases = {}
        for stamp, summary in db.execute("""SELECT stamp,summary FROM reviews
                WHERE json_extract(summary,'$.projectId') IS ? ORDER BY id DESC LIMIT ?""",(project_id,keep)):
            data = json.loads(summary)
            fingerprint = data.pop("archive_id",None)
            if fingerprint:
                data["project"] = aliases.setdefault(fingerprint,len(aliases)+1)
            rows.append(dict(time=stamp+"Z",**data))
        return rows


def recent(project_id:int | None=None):
    return history(project_id=project_id)
