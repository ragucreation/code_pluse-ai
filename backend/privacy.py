from contextlib import closing
import sqlite3
from typing import Literal
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
import history

router=APIRouter(prefix="/api")

class Policy(BaseModel):
    local:bool=False
    preview:bool=False
    days:int=Field(default=0,ge=0,le=3650)

def policy(project:int=0):
    with closing(sqlite3.connect(history.DB)) as db:
        history.retention(db)
        rows=dict(db.execute("SELECT name,value FROM preferences WHERE name IN (?,?,?)",("local","preview",f"days:{project}")))
        return Policy(local=rows.get("local")=="1",preview=rows.get("preview")=="1",days=int(rows.get(f"days:{project}",0)))

router.get("/privacy")(policy)

@router.post("/privacy")
def save_policy(data:Policy,project:int=0):
    if project and not any(p["id"]==project for p in history.projects()):
        raise HTTPException(404,"Project unavailable")
    with closing(sqlite3.connect(history.DB)) as db:
        history.retention(db)
        db.executemany("INSERT OR REPLACE INTO preferences VALUES (?,?)",
            [("local",int(data.local)),("preview",int(data.preview)),(f"days:{project}",data.days)])
        db.commit()
    history.history(project_id=project or None)
    return data

def table(db):
    db.execute("CREATE TABLE IF NOT EXISTS activity(stamp TEXT DEFAULT CURRENT_TIMESTAMP,event TEXT,status TEXT)")

def audit(event,status):
    if event not in ('Scan','AI request','Export','Advisories') or status not in ('Success','Failed','Incomplete','Blocked','Requested'):
        raise ValueError("Unknown event")
    try:
        with closing(sqlite3.connect(history.DB)) as db:
            table(db)
            db.execute("INSERT INTO activity(event,status) VALUES(?,?)",(event,status))
            db.execute("DELETE FROM activity WHERE rowid <= (SELECT max(rowid)-500 FROM activity)")
            db.commit()
    except sqlite3.Error:
        import logging
        logging.warning("Activity storage unavailable")

@router.get("/activity")
def activity():
    with closing(sqlite3.connect(history.DB)) as db:
        table(db)
        return [dict(time=t+'Z',event=e,status=s) for t,e,s in db.execute("SELECT stamp,event,status FROM activity ORDER BY rowid DESC LIMIT 500")]

@router.post("/activity/export")
def export_event(status:Literal['Requested','Failed']):
    audit("Export",status)
    return {"ok":True}
