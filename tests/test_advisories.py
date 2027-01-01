import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from app import app
from dependency_checks import inventory
from privacy import Policy
import httpx

class AdvisoryTest(unittest.TestCase):
    def test_selection(self):
        files={'requirements.txt':b'demo==1.2.3\nunknown>=2','package-lock.json':b'{"packages":{"node_modules/demo":{"version":"2.0.0"}}}','hidden/package.json':b'{"dependencies":{"hidden":"1.0.0"}}'}
        inv=inventory(files,[{'file':'hidden/package.json'}],{'Gitleaks':[3,3]})
        self.assertEqual(len(inv['packages']),2)
        self.assertEqual(inv['skipped'],2)
        self.assertTrue(inventory(files,[],{'Gitleaks':[2,3]})['blocked'])
    @patch('privacy.audit')
    @patch('httpx.AsyncClient.post')
    def test_results(self,send,audit):
        c=TestClient(app)
        payload={'approved':True,'packages':[dict(ecosystem='npm',name='example',version='1.0.0')]}
        with patch('privacy.policy',return_value=Policy(local=True)):
            self.assertEqual(c.post('/api/advisories',json=payload).status_code,403)
            send.assert_not_called()
        with patch('privacy.policy',return_value=Policy()):
            send.return_value=httpx.Response(200,json={'results':[{'vulns':[{'id':'DEMO-1'}]}]},request=httpx.Request('POST','https://api.osv.dev'))
            self.assertEqual(c.post('/api/advisories',json=payload).json()[0]['ids'],['DEMO-1'])
            send.side_effect=httpx.ReadTimeout('timeout')
            self.assertEqual(c.post('/api/advisories',json=payload).status_code,502)
