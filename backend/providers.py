from contextlib import closing
from typing import Literal
import json
import os
import sqlite3
import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field, SecretStr
import history

DEFAULTS = {
    "Gemini": ("gemini-3.5-flash-lite", None, "GEMINI_API_KEY"),
    "Claude": ("claude-sonnet-4-6", None, "ANTHROPIC_API_KEY"),
    "OpenAI": ("gpt-4.1-mini", None, "OPENAI_API_KEY"),
    "Ollama": ("", 11434, None),
    "Local": ("", 1234, None),
}


class Choice(BaseModel):
    provider: Literal["Gemini","Claude","OpenAI","Ollama","Local"]
    model: str = Field(default="",max_length=160,pattern=r"^[a-zA-Z0-9_./:-]*$")
    port: int | None = Field(default=None,ge=1024,le=65535)
    apiKey: SecretStr | None = None
    clearKey: bool = False


def connection():
    db=sqlite3.connect(history.DB)
    history.retention(db)
    db.execute("CREATE TABLE IF NOT EXISTS providers(name TEXT PRIMARY KEY, model TEXT, port INTEGER, credential BLOB)")
    return db


def protect(value, decrypt=False):
    try:
        import win32crypt
        if decrypt:
            return win32crypt.CryptUnprotectData(value,None,None,None,1)[1].decode()
        return win32crypt.CryptProtectData(value.encode(),"CodePulse",None,None,None,1)
    except Exception:
        raise HTTPException(503,"Windows credential storage unavailable. Use a server environment key.") from None


def settings():
    with closing(connection()) as db:
        active=db.execute("SELECT value FROM preferences WHERE name='provider'").fetchone()
        profiles={}
        for name,(model,port,env) in DEFAULTS.items():
            row=db.execute("SELECT model,port,credential FROM providers WHERE name=?",(name,)).fetchone()
            if row:
                model,port=row[:2]
            source="Windows" if row and row[2] else "Environment" if env and os.getenv(env,"").strip() else "None"
            profiles[name]=dict(model=model,port=port,source=source)
        tables={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        def count(name):
            return db.execute("SELECT count(*) FROM "+name).fetchone()[0] if name in tables else 0
        return dict(active=active[0] if active else "Gemini",profiles=profiles,
                    database=dict(engine="SQLite",size=os.path.getsize(history.DB),projects=count("projects"),
                                  scans=count("reviews"),retention=history.retention(db)))


def resolve(gemini_key,choice=None,save=False):
    with closing(connection()) as db:
        active=db.execute("SELECT value FROM preferences WHERE name='provider'").fetchone()
        name=choice.provider if choice else active[0] if active else "Gemini"
        model,port,env=DEFAULTS[name]
        row=db.execute("SELECT model,port,credential FROM providers WHERE name=?",(name,)).fetchone()
        stored=row[2] if row else None
        if row:
            model,port=row[:2]
        if choice:
            model=choice.model.strip()
            port=choice.port if DEFAULTS[name][1] else None
            if DEFAULTS[name][1] and (not port or port==8000):
                raise HTTPException(400,"Choose a local model server port other than 8000.")
            if name=="Gemini" and any(x in model for x in ("/",":","..")):
                raise HTTPException(400,"Enter a Gemini model ID without a path.")
            if choice.clearKey:
                stored=None
            if choice.apiKey and choice.apiKey.get_secret_value().strip():
                value=choice.apiKey.get_secret_value().strip()
                if len(value)>4096 or not value.isascii() or not value.isprintable():
                    raise HTTPException(400,"Invalid API key format.")
                stored=protect(value)
            if row and row[1]!=port and stored and not choice.apiKey:
                raise HTTPException(400,"Clear or replace the saved key when changing ports.")
        if save:
            if not model:
                raise HTTPException(400,"Choose or enter a model.")
            db.execute("INSERT OR REPLACE INTO providers VALUES(?,?,?,?)",(name,model,port,stored))
            db.execute("INSERT OR REPLACE INTO preferences VALUES('provider',?)",(name,))
            db.commit()
        token=protect(stored,True) if stored else gemini_key if name=="Gemini" else os.getenv(env,"").strip() if env else ""
        return name,model,port,token


async def request_ai(config, messages=None, system=""):
    name,model,port,token=config
    import privacy
    if privacy.policy().local and name not in ("Local","Ollama"):
        raise HTTPException(403,"Local only is enabled. Choose a local model in Settings.")
    if not port and not token:
        raise HTTPException(503,"Set the provider API key in Settings.")
    root={"Gemini":"https://generativelanguage.googleapis.com/v1beta",
          "Claude":"https://api.anthropic.com/v1","OpenAI":"https://api.openai.com/v1"}.get(name,f"http://127.0.0.1:{port}/v1")
    headers={"Authorization":"Bearer "+token} if token else {}
    if name=="Gemini":
        headers={"x-goog-api-key":token}
    elif name=="Claude":
        headers={"x-api-key":token,"anthropic-version":"2023-06-01"}
    try:
        async with httpx.AsyncClient(timeout=100 if port else 28,trust_env=False) as client:
            if messages is None:
                url=f"http://127.0.0.1:{port}/api/tags" if name=="Ollama" else root+"/models"
                response=await client.get(url,headers=headers,timeout=12)
            elif name=="Gemini":
                candidates=[]
                for m in (model,"gemini-3.5-flash-lite","gemini-flash-lite-latest"):
                    if m and m not in candidates:
                        candidates.append(m)
                last_status=None
                response=None
                for candidate in candidates:
                    url=root+"/models/"+candidate+":generateContent"
                    payload={"systemInstruction":{"parts":[{"text":system}]},
                             "contents":[dict(role=m.role,parts=[dict(text=m.text)]) for m in messages]}
                    try:
                        response=await client.post(url,headers=headers,json=payload)
                    except httpx.TimeoutException:
                        last_status=504
                        continue
                    if response.status_code in (503,504,404) and candidate!=candidates[-1]:
                        last_status=response.status_code
                        continue
                    break
                if response is None:
                    raise HTTPException(502,"Gemini timed out. Please try again in a moment.")
                if response.status_code in (503,504):
                    raise HTTPException(503,"Gemini is temporarily busy (high demand). Please retry in a moment.")
            else:
                turns=[dict(role="assistant" if m.role=="model" else "user",content=m.text) for m in messages]
                if name=="Claude":
                    url=root+"/messages"
                    payload=dict(model=model,messages=turns,system=system,max_tokens=2048)
                else:
                    url=root+"/chat/completions"
                    payload=dict(model=model,messages=[dict(role="system",content=system),*turns],stream=False)
                    if name=="Ollama":
                        url=f"http://127.0.0.1:{port}/api/chat"
                response=await client.post(url,headers=headers,json=payload)
        if response.status_code in (401,403,429):
            raise HTTPException(response.status_code,"Provider rejected access or quota. Check Settings.")
        response.raise_for_status()
        data=response.json()
        if messages is None:
            items=data["models"] if name in ("Gemini","Ollama") else data["data"]
            return sorted({str(item.get("id") or item.get("name","")).removeprefix("models/") for item in items
                           if name!="Gemini" or "generateContent" in item.get("supportedGenerationMethods",[])})
        if name=="Gemini":
            answer="".join(p.get("text","") for p in data["candidates"][0]["content"]["parts"] if not p.get("thought"))
        elif name=="Claude":
            answer="".join(p.get("text","") for p in data["content"] if p.get("type")=="text")
        elif name=="Ollama":
            answer=data["message"]["content"]
        else:
            answer=data["choices"][0]["message"]["content"]
        if not isinstance(answer,str) or not answer.strip():
            raise ValueError()
        return answer.strip()
    except (httpx.HTTPError,ValueError,TypeError,IndexError,KeyError,AttributeError):
        raise HTTPException(502,"No valid response. Check the provider, server port and model in Settings.") from None
