import io
import uuid
import tempfile
import unittest
import zipfile
from unittest.mock import patch
from test_app import client


def archive(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, value in files.items():
            z.writestr(name, value)
    return buf.getvalue()


class ReviewTests(unittest.TestCase):
    def test_local_access(self):
        import base64
        with patch("app.access_password","sample"):
            self.assertEqual(client.get("/api/history").status_code,401)
            auth="Basic "+base64.b64encode(b"codepulse:sample").decode()
            response=client.get("/api/status",headers={"Authorization":auth})
            self.assertTrue(response.json()["passwordProtected"])
            self.assertEqual(response.headers["cache-control"],"no-store")
        self.assertEqual(client.post("/api/review",headers={"Origin":"https://example.org"}).status_code,403)

    def test_partial_report(self):
        from review import inspect_zip
        import subprocess
        with patch("review.subprocess.run",side_effect=subprocess.TimeoutExpired("scanner",45)):
            data=inspect_zip(archive({"notes.txt":"demo"}))
        self.assertTrue(data["partial"])
        self.assertIn("Timed out",data["errors"]["Gitleaks"])
        self.assertEqual(data["excluded"][0]["file"],"notes.txt")
    def test_read_only_documents(self):
        from review import readable_sources
        docs = {"notes.TXT": b"hello", "README.md": b"# Heading", "private.md": b"private"}
        self.assertEqual(readable_sources(docs, [], {"Gitleaks":[2,3]}), {})
        self.assertEqual(readable_sources(docs, [{"file":"private.md"}], {"Gitleaks":[3,3]}),
                         {"notes.TXT":"hello", "README.md":"# Heading"})

    def test_source_lines(self):
        from review import source_previews
        findings=[{"file":"app.ts","line":n} for n in (1,4,7,99)]
        texts={"app.ts":b"one\r\ntwo\r\nthree\r\nfour\r\nfive\r\nsix\r\nseven"}
        first,middle,last,missing=source_previews(findings,texts,set(),True)
        self.assertEqual(first["lines"],["one","two","three"])
        self.assertEqual(middle,{"start":2,"lines":["two","three","four","five","six"]})
        self.assertEqual(last["lines"][-1],"seven")
        self.assertIn("hidden",missing)
        for blocked,checked in [({"app.ts"},True),(set(),False)]:
            self.assertTrue(all("hidden" in p for p in source_previews(findings,texts,blocked,checked)))
    def test_projects(self):
        with tempfile.TemporaryDirectory() as folder, patch("history.DB",folder+"/db"):
            r=client.post("/api/projects",json={"name":" Demo "})
            self.assertEqual(r.status_code,201)
            self.assertEqual(client.post("/api/projects",json={"name":"demo"}).status_code,409)
            self.assertEqual(client.get("/api/projects").json()[0]["name"],"Demo")
            self.assertEqual(client.post("/api/review?project_id=999",content=b"").status_code,404)
            response=client.post("/api/review?project_id=1",content=archive({"notes.txt":"hello"}),
                                 headers={"Accept":"application/x-ndjson"})
            self.assertIn('"result"',response.text)
            self.assertEqual(len(client.get("/api/history?project_id=1").json()),1)
            self.assertEqual(client.get("/api/history").json(),[])

    def test_invalid(self):
        for data in [b"bad",archive({"../bad.py":"x"}),archive({"nested.zip":"x"}),
                     archive({"big.js":b"x"*(5*1024*1024+1)}),archive({})]:
            self.assertEqual(client.post("/api/review",content=data).status_code,422)

    def test_auto_skip_non_source_and_vendor(self):
        body = archive({
            "main.py": "pass",
            "large.py": b"x" * (5*1024*1024+1),
            "image.png": b"not source",
            "unknown.xyz": "text",
            "bad.md": b"bad\xff",
            "hidden.txt": b"bad\x00",
            "inner.rar": "nested",
            "a.js": b"PK\x03\x04",
            "node_modules/pkg/index.js": "console.log(1)",
            ".env.local": "SECRET=123",
        })
        res = client.post("/api/validate", content=body)
        self.assertEqual(res.status_code, 200)
        info = res.json()
        self.assertTrue(info["valid"])
        self.assertEqual(info["scannable"], 1)
        self.assertEqual(info["oversized"], 1)
        self.assertEqual(info["skipped"], 9)

    def test_archive_limits_and_conflicts(self):
        from review import unpack_zip
        from fastapi import HTTPException
        for files in ({"a.py":"x","a.py/b.py":"y"}, {"dir/":"data","a.py":"x"},
                      {f"{i}.py":"x" for i in range(25001)}):
            with self.assertRaises(HTTPException):
                unpack_zip(archive(files))
        buf = io.BytesIO()
        with zipfile.ZipFile(buf,"w",zipfile.ZIP_DEFLATED) as z:
            for i in range(205):
                z.writestr(f"{i}.txt", b"x"*(5*1024*1024))
        with self.assertRaises(HTTPException) as ctx:
            unpack_zip(buf.getvalue())
        self.assertIn("1024 MiB", ctx.exception.detail)

    def test_validate_endpoint(self):
        ok = client.post("/api/validate", content=archive({"src/app.PY":"x = 1", "README.md":"x", "package.json":"{}", "LICENSE":"ok", "limit.ts":b"x"*(5*1024*1024)}))
        self.assertEqual(ok.status_code, 200)
        body = ok.json()
        self.assertTrue(body["valid"])
        self.assertEqual(body["scannable"], 2)
        self.assertEqual(body["skipped"], 3)
        self.assertEqual(body["oversized"], 0)
        bad = client.post("/api/validate", content=b"not-a-zip")
        self.assertEqual(bad.status_code, 422)
        nested = client.post("/api/validate", content=archive({"inner.zip": "x"}))
        self.assertEqual(nested.status_code, 422)

    def test_mixed(self):
        with tempfile.TemporaryDirectory() as folder, patch("history.DB", folder+"/db"):
            dummy = "ghp_" + uuid.uuid4().hex + "abcd"
            files = {"sample.py":"import os\nassert True\nx = 1 if flag else 1\n",
                     "a.js":"debugger;", "b.jsx":"debugger; const x=<span/>;",
                     "c.ts":"debugger; let x:number=0;", "d.tsx":"debugger; const y=<span/>;",
                     "settings.txt":dummy}
            res=client.post("/api/review",content=archive(files))
            self.assertEqual(res.status_code,200)
            data=res.json()
            print(data["counts"],[(f["tool"],f["rule"]) for f in data["findings"]],flush=True)
            self.assertFalse(data["partial"])
            self.assertTrue(data["completedAt"]>=data["startedAt"])
            for tool in data["counts"]:
                self.assertTrue(data["tools"][tool]["rules"])
                self.assertTrue(data["tools"][tool]["version"])
                self.assertIn(tool,data["exitCodes"])
            self.assertEqual({f["tool"] for f in data["findings"]},set(data["counts"]))
            self.assertNotIn(dummy,res.text)
            for finding,preview in zip(data["findings"],data["previews"],strict=True):
                if finding["tool"]=="Gitleaks":
                    self.assertIn("hidden",preview)
                else:
                    self.assertEqual(preview["lines"][finding["line"]-preview["start"]],
                                     files[finding["file"]].splitlines()[finding["line"]-1])
            self.assertTrue(all("originalSeverity" in f for f in data["findings"]))
            self.assertTrue(any(f["tool"]=="ESLint" and f["originalSeverity"]==2 and f["severity"]=="Error" for f in data["findings"]))
            saved=client.get("/api/history")
            self.assertNotIn("sample.py",saved.text)
            self.assertNotIn("previews",saved.text)
            self.assertEqual(saved.json()[0]["counts"],data["counts"])
            self.assertEqual(saved.json()[0]["originalSeverity"]["ESLint"]["2"],4)
            self.assertEqual(saved.json()[0]["project"],1)
            self.assertNotIn("archive_id",saved.text)
