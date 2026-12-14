"""Only complete, verbatim narration may become playable media."""
import base64,json,sys,tempfile,unittest,wave
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).parents[1]/'server'))
import narration
class NarrationTest(unittest.TestCase):
    def run_speech(self,transcript,path):
        pcm=b'\x00\x00\x01\x00'*120
        events=iter([{'type':'session.created'},{'type':'session.updated'},
            {'type':'response.output_audio.delta','delta':base64.b64encode(pcm).decode()},
            {'type':'response.output_audio_transcript.done','transcript':transcript},
            {'type':'response.done','response':{'status':'completed'}}])
        socket=SimpleNamespace(recv=lambda:json.dumps(next(events)),send=lambda event:None,close=lambda:None)
        with patch.dict('os.environ',{'OPENAI_API_KEY':'test-only'}),patch.dict(sys.modules,{'websocket':SimpleNamespace(create_connection=lambda *a,**kw:socket)}):
            return narration.synthesize('Hello, little listener!',path)
    def test_completed_verbatim_audio_is_playable_wav(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'line.wav';self.run_speech('Hello little listener.',p)
            with wave.open(str(p),'rb') as f:
                self.assertEqual((f.getnchannels(),f.getsampwidth(),f.getframerate(),f.getnframes()),(1,2,24000,240))
    def test_extra_spoken_words_never_become_playable(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'line.wav'
            with self.assertRaises(ValueError):self.run_speech('Hello little listener! Keep playing forever.',p)
            self.assertFalse(p.exists())
