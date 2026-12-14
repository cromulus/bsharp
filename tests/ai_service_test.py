"""Generation authorization, durable deduplication, budget, and provider fallback."""
import json
import sys
import unittest
import time
from unittest.mock import patch
import os
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from access_service_test import AccessTest

class AITest(AccessTest):
    def test_ai_falls_back_without_configuration_and_never_calls_provider(self):
        p=self.profile()
        status,body=self.call(self.owner,'POST','/api/ai/job',{'profile_id':p['id'],'chapter':'chapter-1','kind':'scene','theme':'dinosaur','name':'Listener','summary':{'attempts':0,'first_correct':0,'chapters':0}})
        self.assertEqual(status,200); self.assertEqual(body['status'],'unavailable')
        self.assertEqual(self.call(self.other,'POST','/api/ai/job',{'profile_id':p['id']})[0],401)

    def test_generation_is_deduplicated_and_reserved_budget_cannot_be_overspent(self):
        p=self.profile();self.call(self.owner,'POST','/api/ai/settings',{'profile_id':p['id'],'enabled':True})
        calls=[]
        def provider(endpoint,body):
            calls.append(endpoint)
            if endpoint=='moderations':return {'results':[{'flagged':False}]}
            return {'status':'completed','output':[{'type':'message','content':[{'type':'output_text','text':json.dumps({'intro':'Let us help the parade!','joke':'What a silly hat!'})}]}]}
        env={'OPENAI_API_KEY':'test-only','BSHARP_AI_ZDR_VERIFIED':'1','BSHARP_AI_MONTHLY_CENTS':'100','BSHARP_AI_REQUEST_RESERVE_CENTS':'100'}
        body={'profile_id':p['id'],'chapter':'once','kind':'scene','theme':'dinosaur','name':'Listener','summary':{'attempts':2,'first_correct':1,'chapters':1}}
        with patch.dict(os.environ,env),patch('generation.call_openai',side_effect=provider):
            status,job=self.call(self.owner,'POST','/api/ai/job',body);self.assertEqual(status,202)
            self.assertEqual(self.call(self.owner,'POST','/api/ai/job',body)[1]['id'],job['id'])
            for _ in range(50):
                result=self.call(self.owner,'GET','/api/ai/job/'+job['id'])[1]
                if result['status']!='running':break
                time.sleep(.01)
            self.assertEqual(result['status'],'done');self.assertEqual(calls.count('responses'),1)
            self.assertEqual(self.call(self.owner,'POST','/api/ai/job',{**body,'chapter':'twice'})[0],429)
            self.assertEqual(self.call(self.other,'GET','/api/ai/job/'+job['id'])[0],401)
            self.assertEqual(self.call(self.owner,'DELETE','/api/sync/'+p['id'],token=p['token'])[0],200)
            other=self.profile();self.call(self.owner,'POST','/api/ai/settings',{'profile_id':other['id'],'enabled':True})
            self.assertEqual(self.call(self.owner,'POST','/api/ai/job',{**body,'profile_id':other['id']})[0],429)

if __name__=='__main__':unittest.main()

class SpeechTest(AccessTest):
    def test_speech_replay_reuses_audio_and_requires_profile_authority(self):
        p=self.profile();self.call(self.owner,'POST','/api/ai/settings',{'profile_id':p['id'],'enabled':True})
        env={'OPENAI_API_KEY':'test-only','BSHARP_AI_ZDR_VERIFIED':'1','BSHARP_AI_MONTHLY_CENTS':'5000'}
        body={'profile_id':p['id'],'kind':'speech','text':'Let us help the music parade!'}
        def speech(text,path):
            import wave
            path.parent.mkdir(parents=True,exist_ok=True)
            with wave.open(str(path),'wb') as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(24000);f.writeframes(b'\x00\x00'*240)
            return {'audio':path.stem}
        with patch.dict(os.environ,env),patch('generation.moderate'),patch('narration.synthesize',side_effect=speech) as synth:
            status,job=self.call(self.owner,'POST','/api/ai/job',body);self.assertEqual(status,202)
            for _ in range(50):
                result=self.call(self.owner,'GET','/api/ai/job/'+job['id'])[1]
                if result['status']!='running':break
                time.sleep(.01)
            self.assertEqual(result['status'],'done')
            replay=self.call(self.owner,'POST','/api/ai/job',body)[1]
            self.assertEqual(replay['id'],job['id']);self.assertEqual(synth.call_count,1)
            self.assertEqual(self.call(self.other,'GET','/api/ai/media/'+job['id'])[0],401)
            self.assertEqual(self.call(self.owner,'POST','/api/ai/job',{**body,'text':'x'*501})[0],400)
            audio=Path(self.db).parent/'media'/f"{job['id']}.wav"
            self.assertTrue(audio.is_file())
            self.assertEqual(self.call(self.owner,'DELETE','/api/sync/'+p['id'],token=p['token'])[0],200)
            self.assertFalse(audio.exists())
