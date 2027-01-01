import unittest,tempfile,sqlite3,json
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from app import app
import history
from dependency_checks import dependency_checks

class PrivacyTests(unittest.TestCase):
    def setUp(self):
        directory=tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        db=patch('history.DB',str(Path(directory.name)/'test.sqlite'))
        db.start()
        self.addCleanup(db.stop)
        self.client=TestClient(app)
    def test_block(self):
        c=self.client
        self.assertEqual(c.post('/api/privacy',json={'local':True,'preview':True,'days':7}).status_code,200)
        payload=[{'role':'user','text':'private-example'}]
        with patch('providers.resolve',return_value=('Gemini','demo',None,'fake')),patch('httpx.AsyncClient.post') as send:
            self.assertEqual(c.post('/api/chat',json=payload).status_code,403)
            self.assertEqual(c.post('/api/chat',json=payload,headers={'x-codepulse-preview':'approved'}).status_code,403)
            send.assert_not_called()
        self.assertEqual(c.get('/api/privacy?project=1').json()['days'],0)
        c.post('/api/activity/export?status=Requested')
        rows=c.get('/api/activity').json()
        self.assertEqual(len(rows),3)
        self.assertNotIn('private-example',str(rows))
        self.assertEqual(set(rows[0]),{'time','event','status'})
    def test_retention(self):
        history.history()
        with sqlite3.connect(history.DB) as db:
            for project in [None,2]:
                db.execute("INSERT INTO reviews(stamp,summary) VALUES ('2001-01-01',?)",(json.dumps({'projectId':project}),))
        db.close()
        self.client.post('/api/privacy',json={'days':7})
        self.assertEqual(len(history.history()),0)
        self.assertEqual(len(history.history(project_id=2)),1)
    def test_manifests(self):
        rows=dependency_checks({'requirements.txt':b'test==1.0\nexample>=2','package.json':b'{"dependencies":{"example":"^1.0.0"}}','demo/package.json':b'{'})
        self.assertEqual(rows[0]['issues'][0]['line'],2)
        self.assertEqual(rows[1]['total'],1)
        self.assertEqual(rows[2]['status'],'Unreadable')
