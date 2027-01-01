import re
import httpx
from fastapi import HTTPException
from pydantic import BaseModel,Field
from typing import Literal
import privacy

class Package(BaseModel):
    ecosystem:Literal["PyPI","npm"]
    name:str=Field(max_length=214,pattern=r"^(?:@[A-Za-z0-9_.-]+/)?[A-Za-z0-9_.-]+$")
    version:str=Field(max_length=80,pattern=r"^[0-9][a-zA-Z0-9_.+!-]*$")

class Selection(BaseModel):
    approved:Literal[True]
    packages:list[Package]=Field(min_length=1,max_length=500)

async def lookup(data:Selection):
    if privacy.policy().local:
        raise HTTPException(403,"Local only blocks online advisory checks.")
    output=[]
    try:
        async with httpx.AsyncClient(timeout=18,trust_env=False) as client:
            for i in range(0,len(data.packages),100):
                if privacy.policy().local:raise HTTPException(403,"Local only enabled.")
                queries=[dict(package=dict(name=p.name,ecosystem=p.ecosystem),version=p.version) for p in data.packages[i:i+100]]
                res=await client.post("https://api.osv.dev/v1/querybatch",json=dict(queries=queries))
                res.raise_for_status()
                rows=res.json()["results"]
                if not isinstance(rows,list) or len(rows)!=len(queries):raise ValueError()
                for row in rows:
                    if not isinstance(row,dict) or set(row)-{"vulns","next_page_token"}:raise ValueError()
                    ids=[v["id"] for v in row.get("vulns",[])]
                    if not all(re.fullmatch(r"[A-Za-z0-9_.:-]+",v) for v in ids):raise ValueError()
                    output.append(dict(ids=ids,partial=bool(row.get("next_page_token"))))
    except (httpx.HTTPError,KeyError,ValueError,TypeError):
        raise HTTPException(502,"OSV unavailable or invalid response. No conclusion possible.") from None
    return output
