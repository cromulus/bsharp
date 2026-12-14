"""Approval and per-child authorization over the real HTTP service."""
import http.cookiejar
import importlib.util
import json
import sys
import tempfile
import threading
import unittest
import urllib.request
import urllib.error
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parents[1] / 'server'))
import sync as service
import access

class AccessTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.db=str(Path(self.tmp.name)/'test.sqlite3')
        self.server=service.create_server(('127.0.0.1',0),self.db,allowed_origin="http://localhost",require_access=True)
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True); self.thread.start()
        self.url=f'http://127.0.0.1:{self.server.server_port}'
        self.owner=self.client(); self.other=self.client(); self.third=self.client()
        code=access.recovery_code(self.db)
        self.assertEqual(self.call(self.owner,'POST','/api/access/recover',{'code':code,'label':'Owner'})[0],200)
    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join(); self.tmp.cleanup()
    def client(self):
        return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def call(self,c,m,p,b=None,token=None):
        h={'Content-Type':'application/json'}
        if token: h['Authorization']='Bearer '+token
        req=urllib.request.Request(self.url+p,headers=h,data=json.dumps(b).encode() if b is not None else None,method=m)
        try:r=c.open(req)
        except urllib.error.HTTPError as e:r=e
        with r:return r.status,json.loads(r.read())
    def profile(self):
        status,p=self.call(self.owner,'POST','/api/sync',{'data':'encrypted'})
        self.assertEqual(status,201); return p
    def request(self,c,inv,kind='sync'):
        return self.call(c,'POST','/api/access/request',{'invite':inv['code'],'kind':kind,'label':'Test phone','public_key':'A'*392})[1]
    def test_pending_and_uninvited_are_denied(self):
        p=self.profile()
        self.assertEqual(self.call(self.other,'POST','/api/sync',{'data':'x'})[0],401)
        self.assertEqual(self.call(self.other,'GET','/api/sync/'+p['id'],token=p['token'])[0],401)
        inv=self.call(self.owner,'POST','/api/access/invite',{'profile_id':p['id']})[1]
        req=self.request(self.other,inv)
        self.assertEqual(self.call(self.other,'GET','/api/access/session')[0],401)
        self.assertEqual(self.call(self.third,'GET','/api/access/request/'+req['id'])[0],404)
    def test_profile_grant_is_bidirectional_and_isolated_and_revocable(self):
        a,b=self.profile(),self.profile()
        inv=self.call(self.owner,'POST','/api/access/invite',{'profile_id':a['id']})[1]
        req=self.request(self.other,inv)
        path='/api/access/request/'+req['id']
        self.assertEqual(self.call(self.third,'POST',path,{'approve':True,'envelope':'cipher'})[0],401)
        self.assertEqual(self.call(self.owner,'POST',path,{'approve':True,'envelope':'cipher'})[0],200)
        self.assertEqual(self.call(self.owner,'POST',path,{'approve':True,'envelope':'cipher'})[0],200)
        self.assertEqual(self.call(self.other,'GET',path)[1]['envelope'],'cipher')
        self.assertEqual(self.call(self.other,'GET','/api/sync/'+b['id'],token=b['token'])[0],404)
        status,state=self.call(self.other,'PUT','/api/sync/'+a['id'],{'revision':1,'operation':'other','data':'child-a'},a['token'])
        self.assertEqual(status,200)
        self.assertEqual(self.call(self.owner,'GET','/api/sync/'+a['id'],token=a['token'])[1]['data'],'child-a')
        self.assertEqual(self.call(self.other,'DELETE','/api/sync/'+a['id'],token=a['token'])[0],403)
        self.assertEqual(self.call(self.other,'POST','/api/access/invite',{'profile_id':a['id']})[0],403)
        self.assertEqual(self.call(self.owner,'POST','/api/access/revoke',{'profile_id':a['id'],'device_id':req['device_id']})[0],200)
        self.assertIn(self.call(self.other,'GET','/api/sync/'+a['id'],token=a['token'])[0],[401,404])
        self.assertEqual(self.call(self.owner,'GET','/api/sync/'+b['id'],token=b['token'])[0],200)
    def test_approved_account_starts_independent_and_qr_cannot_reuse_approval(self):
        p=self.profile()
        inv=self.call(self.owner,'POST','/api/access/invite',{})[1]
        req=self.request(self.other,inv,'account')
        path='/api/access/request/'+req['id']
        self.assertEqual(self.call(self.owner,'POST',path,{'approve':True})[0],200)
        me=self.call(self.other,'GET','/api/access/session')[1]
        self.assertEqual(me['profiles'],[]); self.assertFalse(me['can_invite'])
        self.assertEqual(self.call(self.other,'GET','/api/sync/'+p['id'],token=p['token'])[0],404)
        self.assertEqual(self.call(self.other,'POST','/api/sync',{'data':'own-child'})[0],201)
        again=self.request(self.third,inv,'account')
        self.assertNotEqual(again['id'],req['id'])
        self.assertEqual(self.call(self.third,'GET','/api/access/session')[0],401)
    def test_general_invitation_can_share_a_child_chosen_by_the_inviter(self):
        p=self.profile(); inv=self.call(self.owner,'POST','/api/access/invite',{})[1]
        req=self.request(self.other,inv,'sync');path='/api/access/request/'+req['id']
        self.assertEqual(self.call(self.owner,'POST',path,{'approve':True,'envelope':'cipher'})[0],403)
        self.assertEqual(self.call(self.owner,'POST',path,{'approve':True,'profile_id':p['id'],'envelope':'cipher'})[0],200)
        self.assertEqual(self.call(self.other,'GET',path)[1]['profile_id'],p['id'])
        self.assertEqual(self.call(self.other,'GET','/api/sync/'+p['id'],token=p['token'])[0],200)
    def test_recovery_is_one_use_and_missing_code_never_bootstraps(self):
        self.assertEqual(self.call(self.other,'POST','/api/access/recover',{'code':'wrong','label':'x'})[0],403)
        code=access.recovery_code(self.db)
        self.assertEqual(self.call(self.other,'POST','/api/access/recover',{'code':code,'label':'Owner again'})[0],200)
        self.assertEqual(self.call(self.third,'POST','/api/access/recover',{'code':code,'label':'intruder'})[0],403)

if __name__=='__main__':unittest.main()
