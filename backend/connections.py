import ast
import json
import posixpath as path
import subprocess
from html.parser import HTMLParser
from pathlib import Path

_IMPORTS_MJS = str(Path(__file__).resolve().parent.parent / "scripts" / "imports.mjs")


def connections(texts, node, env):
    links = {}
    skipped = []
    scripts = {}
    files = set(texts)
    roots = {p.partition('/')[0] for p in files}
    root = next(iter(roots)) + '/' if len(roots) == 1 else ''

    def link(src, dest, line, kind):
        dest = path.normpath(dest)
        if dest not in files or dest == src:
            return False
        if len(links) < 5000:
            links.setdefault((src, dest), dict(source=src, target=dest, line=line, kind=kind))
        return True

    class HTML(HTMLParser):
        def handle_starttag(self, tag, attrs):
            if tag not in ('script','link','img','iframe'):
                return
            ref = dict(attrs).get('href' if tag=='link' else 'src') or ''
            if ref and ':' not in ref and not ref.startswith('//'):
                base = root if ref.startswith('/') else path.dirname(src)
                link(src, path.join(base,ref.lstrip('/').split('?')[0].split('#')[0]), self.getpos()[0], tag)

    for src,raw in texts.items():
        if not src.endswith(('.py','.html','.htm','.tsx','.ts','.js','.jsx','.cjs','.mjs')):
            continue
        text = raw.decode('utf-8-sig', errors='replace')
        try:
            if src.endswith(('.html','.htm')):
                HTML().feed(text)
            elif src.endswith('.py'):
                for item in ast.walk(ast.parse(text)):
                    if not isinstance(item,(ast.Import,ast.ImportFrom)):
                        continue
                    level = getattr(item,'level',0)
                    module = (getattr(item,'module',None) or '').replace('.','/')
                    bases = [path.join(path.dirname(src),'../'*(level-1))] if level else [root,root+'src/',path.dirname(src)]
                    for alias in item.names:
                        name = alias.name.replace('.','/')
                        for base in bases:
                            options = [path.join(base,module,name)]
                            if module:
                                options.append(path.join(base,module))
                            if any(link(src,p+suffix,item.lineno,'import') for p in options for suffix in ('.py','/__init__.py')):
                                break
            else:
                scripts[src] = text
        except (SyntaxError, ValueError, RecursionError, AssertionError):
            skipped.append(src)
    if scripts:
        try:
            proc = subprocess.run([node,_IMPORTS_MJS],env=env,input=json.dumps(scripts).encode(),
                                  timeout=18,capture_output=True,check=True)
            rows = json.loads(proc.stdout)
            for src,spec,line in rows:
                stem = path.normpath(path.join(path.dirname(src),spec))
                for suffix in ('','.js','.jsx','.ts','.tsx','.mjs','.cjs','.json','/index.js','/index.jsx','/index.ts','/index.tsx'):
                    if link(src,stem+suffix,line,'import'):
                        break
            if len(rows)>=5000:
                skipped.extend(scripts)
        except (OSError, subprocess.SubprocessError, ValueError):
            skipped.extend(scripts)
    return dict(edges=list(links.values()),skipped=skipped,limited=len(links)>=5000)
