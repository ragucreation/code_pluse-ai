import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import httpx
from test_app import client,sample


class SettingsTests(unittest.TestCase):
    def setUp(self):
        directory=tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.db=Path(directory.name)/"settings.sqlite"
        db=patch("history.DB",str(self.db))
        db.start()
        self.addCleanup(db.stop)

    def test_storage(self):
        self.assertEqual(client.post("/api/settings/storage",json={"retention":50}).status_code,200)
        self.assertEqual(client.get("/api/settings").json()["database"]["retention"],50)
        self.assertEqual(client.post("/api/settings/storage",json={"retention":0}).status_code,422)

    @patch.object(httpx.AsyncClient,"post")
    def test_providers(self,post):
        for name,port,reply in [
            ("Claude",None,{"content":[{"type":"text","text":"ok"}]}),
            ("Ollama",11434,{"message":{"content":"ok"}}),
            ("OpenAI",None,{"choices":[{"message":{"content":"ok"}}]}),
            ("Local",1234,{"choices":[{"message":{"content":"ok"}}]})]:
            data={"provider":name,"model":"demo","port":port,"apiKey":None if port else "synthetic-provider-key"}
            saved=client.post("/api/settings",json=data)
            self.assertEqual(saved.status_code,200)
            self.assertNotIn("synthetic-provider-key",saved.text)
            self.assertNotIn(b"synthetic-provider-key",self.db.read_bytes())
            post.return_value=httpx.Response(200,request=httpx.Request("POST","https://example.org"),json=reply)
            self.assertEqual(client.post("/api/chat",json=sample).json(),{"text":"ok"})
            if port:
                self.assertEqual(post.call_args.kwargs["headers"],{})
                self.assertTrue(post.call_args.args[0].startswith("http://127.0.0.1:"))
        self.assertEqual(client.post("/api/chat",headers={"X-CodePulse-Model":"Gemini/other"},json=sample).status_code,409)

    @patch.object(httpx.AsyncClient,"get")
    def test_discovery(self,get):
        get.return_value=httpx.Response(200,request=httpx.Request("GET","http://localhost"),json={"models":[{"name":"local:1"}]})
        data={"provider":"Ollama","port":11434}
        self.assertEqual(client.post("/api/settings/models",json=data).json()["models"],["local:1"])
        self.assertEqual(client.get("/api/settings").json()["active"],"Gemini")
