import json,re
from pathlib import PurePosixPath

def dependency_checks(texts):
    rows=[]
    for path,raw in texts.items():
        name=PurePosixPath(path).name.lower()
        if name not in ("requirements.txt","package.json"):continue
        text=raw.decode("utf-8-sig",errors="replace") if isinstance(raw,bytes) else raw
        issues=[]
        count=0
        status="Checked"
        if name=="requirements.txt":
            for n,line in enumerate(text.splitlines(),1):
                line=line.strip()
                if not line or line.startswith("#"):continue
                if line.startswith("-"):
                    status="Limited"
                    issues.append(dict(line=n,message="Directive not evaluated"))
                    continue
                count+=1
                if not re.match(r"^[\w.\-]+(?:\[.*?\])?\s*==\s*[\w.+-]+(?:\s|;|$)",line):
                    issues.append(dict(line=n,message="No exact version detected"))
        else:
            try:
                manifest=json.loads(text)
                if not isinstance(manifest,dict):raise ValueError()
                for section in ("dependencies","devDependencies"):
                    entries=manifest.get(section,{})
                    if not isinstance(entries,dict):raise ValueError()
                    for package,value in entries.items():
                        count+=1
                        if not isinstance(value,str) or not re.fullmatch(r"\d+\.\d+\.\d+(?:[-+][\w.-]+)?",value):
                            if len(issues)>=100 or len(text)>100000:
                                issues.append(dict(line=None,message="Version range or non-exact reference"))
                                continue
                            matches=list(re.finditer(re.escape(json.dumps(package))+r"\s*:",text))
                            line=text.count("\n",0,matches[0].start())+1 if len(matches)==1 else None
                            issues.append(dict(line=line,message="Version range or non-exact reference"))
            except (ValueError,RecursionError):
                status="Unreadable"
        rows.append(dict(file=path,status=status,count=count,issues=issues[:100],total=len(issues)))
    return rows

def inventory(texts,alerts,counts):
    if counts["Gitleaks"][0]!=len(texts):
        return dict(packages=[],skipped=0,blocked=True)
    blocked={a["file"] for a in alerts}
    packages={}
    skipped=0
    for path,data in texts.items():
        filename=PurePosixPath(path).name.lower()
        if filename not in ("package.json","requirements.txt","package-lock.json"):continue
        if path in blocked:
            skipped+=1
            continue
        text=data.decode("utf-8-sig",errors="replace")
        candidates=[]
        if filename=="requirements.txt":
            for line in text.splitlines():
                if not line.strip() or line.lstrip().startswith("#"):continue
                m=re.fullmatch(r"\s*([a-zA-Z0-9_.-]+)(?:\[[^\]]+\])?\s*==\s*([0-9][a-zA-Z0-9.+!-]*)\s*(?:#.*)?",line)
                if m:candidates.append(("PyPI",re.sub(r"[-_.]+","-",m[1]).lower(),m[2]))
                else:skipped+=1
        else:
            try:
                obj=json.loads(text)
                if filename=="package-lock.json":
                    for location,entry in obj["packages"].items():
                        if not location:continue
                        if not isinstance(entry,dict) or "node_modules/" not in location or entry.get("link"):
                            skipped+=1
                            continue
                        candidates.append(("npm",entry.get("name",location.split("node_modules/")[-1]),entry.get("version")))
                else:
                    for section in ("dependencies","devDependencies"):
                        candidates.extend(("npm",k,v) for k,v in obj.get(section,{}).items())
            except (KeyError,TypeError,AttributeError,ValueError,RecursionError):
                skipped+=1
                continue
        for eco,name,v in candidates:
            if (not isinstance(name,str) or not re.fullmatch(r"(?:@[\w.-]+/)?[\w.-]{1,214}",name,re.ASCII)
                or len(name)>214 or not isinstance(v,str) or len(v)>80
                or eco=="npm" and not re.fullmatch(r"\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?",v)):
                skipped+=1
                continue
            key=(eco,name,v)
            if key not in packages and len(packages)>=500:
                skipped+=1
                continue
            packages.setdefault(key,dict(ecosystem=eco,name=name,version=v,file=path))
    return dict(packages=list(packages.values()),skipped=skipped,blocked=False)
