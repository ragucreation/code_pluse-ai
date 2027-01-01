import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import app
import history
import policies

client = TestClient(app.app)


class PolicyAndLearningsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = str(Path(self.tmp.name) / "test.sqlite3")
        self.patcher = patch.object(history, "DB", self.db)
        self.patcher.start()

    def tearDown(self):
        self.patcher.stop()
        self.tmp.cleanup()

    def test_quality_gate_crud_and_evaluate(self):
        r = client.post(
            "/api/quality-gate",
            json={"blockOnSecrets": True, "maxCritical": 0, "maxHigh": 1, "maxErrors": 2, "minScore": 80},
        )
        self.assertEqual(r.status_code, 200)
        got = client.get("/api/quality-gate").json()
        self.assertEqual(got["maxErrors"], 2)
        self.assertEqual(got["minScore"], 80)

        verdict_fail = policies.evaluate_gate({
            "partial": False,
            "scanned": 10,
            "findings": [
                {"tool": "Gitleaks", "severity": "Unrated", "file": "a.env"},
                {"tool": "Ruff", "severity": "Error", "file": "a.py"},
                {"tool": "Ruff", "severity": "Error", "file": "b.py"},
                {"tool": "Ruff", "severity": "Error", "file": "c.py"},
            ],
        })
        self.assertEqual(verdict_fail["status"], "Failed")
        self.assertEqual(len(verdict_fail["reasons"]), 3)

        verdict_pass = policies.evaluate_gate({
            "partial": False,
            "scanned": 10,
            "findings": [{"tool": "Ruff", "severity": "Error", "file": "a.py"}],
        })
        self.assertEqual(verdict_pass["status"], "Passed")

    def test_learnings_crud_and_prompt_block(self):
        created = client.post(
            "/api/learnings",
            json={"kind": "ignore", "rule": "B101", "note": "Allow assert inside tests/ only"},
        )
        self.assertEqual(created.status_code, 201)
        lid = created.json()["id"]
        items = client.get("/api/learnings").json()
        self.assertEqual(len(items), 1)
        block = policies.learnings_prompt_block()
        self.assertIn("B101", block)
        self.assertIn("Allow assert inside tests/ only", block)

        deleted = client.delete(f"/api/learnings/{lid}")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(client.get("/api/learnings").json(), [])



    def test_gate_rounding_and_ci_limits(self):
        import sys
        scripts=str(Path(__file__).resolve().parent.parent/"scripts")
        if scripts not in sys.path:
            sys.path.insert(0,scripts)
        import codepulse_ci
        data={"scanned":8,"findings":[{"tool":"Ruff","file":str(i)} for i in range(7)]}
        self.assertEqual(policies.evaluate_gate(data)["score"],13)
        folder=Path(self.tmp.name)/"sources"
        folder.mkdir()
        (folder/"large.py").write_bytes(b"x"*(5*1024*1024+1))
        with self.assertRaises(ValueError):
            codepulse_ci.build_zip(folder)

    def test_changed_learning_blocks_send(self):
        client.post("/api/privacy",json={"preview":True})
        snapshot=client.get("/api/learning-preview").json()
        client.post("/api/learnings",json={"kind":"rule","note":"Review team preference"})
        headers={"x-codepulse-preview":"approved","x-learning-revision":snapshot["revision"]}
        with patch("providers.request_ai") as send:
            r=client.post("/api/chat",headers=headers,json=[{"role":"user","text":"demo"}])
            self.assertEqual(r.status_code,409)
            send.assert_not_called()

if __name__ == "__main__":
    unittest.main()
