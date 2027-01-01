import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

import app

client = TestClient(app.app)
sample = [{"role": "user", "text": "Explain a loop"}]


class ChatTest(unittest.TestCase):
    def test_ui(self):
        self.assertIn("CodePulse", client.get("/").text)

    @patch.object(app, "key", "")
    def test_missing_key(self):
        self.assertFalse(client.get("/api/status").json()["configured"])
        self.assertEqual(client.post("/api/chat", json=sample).status_code, 503)

    @patch.object(app, "key", "test-only")
    def test_invalid_history(self):
        self.assertEqual(client.post("/api/chat", json=sample * 2).status_code, 400)

    @patch.object(app, "key", "test-only")
    @patch.object(httpx.AsyncClient, "post")
    def test_reply(self, post):
        post.return_value = httpx.Response(200, request=httpx.Request("POST", "https://example.org"),
            json={"candidates": [{"content": {"parts": [{"text": "Answer"}]}}]})
        self.assertEqual(client.post("/api/chat", json=sample).json(), {"text": "Answer"})
        self.assertNotIn("test-only", client.get("/api/status").text)

    @patch.object(app, "key", "test-only")
    @patch.object(httpx.AsyncClient, "post", side_effect=httpx.ReadTimeout("private"))
    def test_timeout(self, post):
        response = client.post("/api/chat", json=sample)
        self.assertEqual(response.status_code, 502)
        self.assertNotIn("private", response.text)

    @patch.object(app, "key", "test-only")
    @patch.object(httpx.AsyncClient, "post")
    def test_reply_with_context(self, post):
        post.return_value = httpx.Response(200, request=httpx.Request("POST", "https://example.org"),
            json={"candidates": [{"content": {"parts": [{"text": "Line 2 has no-debugger."}]}}]})
        payload = {
            "messages": [{"role": "user", "text": "what error in feature04/Summary.js"}],
            "context": '{"focusedFindings":[{"file":"feature04/Summary.js","line":2,"rule":"no-debugger"}]}'
        }
        res = client.post("/api/chat", json=payload)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"text": "Line 2 has no-debugger."})
        sent = post.call_args.kwargs["json"]
        self.assertIn("feature04/Summary.js", sent["systemInstruction"]["parts"][0]["text"])
        self.assertIn("SCAN_CONTEXT", sent["systemInstruction"]["parts"][0]["text"])

    @patch.object(app, "key", "test-only")
    def test_fix_file_blocks_gitleaks(self):
        res = client.post("/api/fix-file", json={
            "filename": "config.env",
            "code": "TOKEN=abc",
            "findings": [{"tool": "Gitleaks", "rule": "github-pat", "line": 1}]
        })
        self.assertEqual(res.status_code, 403)

    @patch.object(app, "key", "test-only")
    @patch.object(app.fix_file, "verify_code")
    @patch.object(httpx.AsyncClient, "post")
    def test_fix_file_and_verify(self, post, verify):
        verify.side_effect = [
            {"findings": [], "checkedTools": ["Gitleaks"], "errors": {}, "secretDetected": False},
            {"findings": [], "checkedTools": ["ESLint", "Gitleaks"], "errors": {}, "secretDetected": False},
        ]
        post.return_value = httpx.Response(200, request=httpx.Request("POST", "https://example.org"),
            json={"candidates": [{"content": {"parts": [{"text": '```json\n{"fixedCode":"export const x = 1;\\n","summary":"Removed debugger statement."}\n```'}]}}]})
        res = client.post("/api/fix-file", json={
            "filename": "Summary.js",
            "code": "debugger;\nexport const x = 1;\n",
            "findings": [{"tool": "ESLint", "rule": "no-debugger", "line": 1, "severity": "Error", "message": "Unexpected debugger"}]
        })
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["fixedCode"], "export const x = 1;\n")
        self.assertEqual(data["beforeCount"], 1)
        self.assertEqual(data["afterCount"], 0)
        self.assertFalse(data["secretBlocked"])

    def test_report_export_ai_commentary(self):
        payload = {
            "title": "demo.zip",
            "subtitle": "Personal · Today",
            "sections": [
                {"heading": "Scan summary", "rows": [{"title": "Scan complete", "text": "1 finding reported.", "color": "#126d59"}]},
                {"heading": "AI commentary (non-authoritative)", "rows": [
                    {"title": "AI summary · Counts & rules only · Gemini · gemini-3.5-flash-lite", "text": "Review the flagged debugger line.", "color": "#5b21b6"}
                ]},
            ],
        }
        for fmt, magic in [("pdf", b"%PDF"), ("docx", b"PK\x03\x04")]:
            res = client.post(f"/api/report/{fmt}", json=payload)
            self.assertEqual(res.status_code, 200, f"{fmt} failed: {res.text}")
            self.assertTrue(res.content.startswith(magic))
            self.assertGreater(len(res.content), 1000)
