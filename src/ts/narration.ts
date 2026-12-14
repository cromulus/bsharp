import {api,accessSession} from './access';
import {getCurrentProfile} from './state';
import {pairFor} from './sync';
import {audioUrlElem,onPlaybackStopped,playMedia,stopPlayback} from './audio';
const clips=new Map<string,string>();
const pending=new Map<string,Promise<string|null>>();
let epoch=0;
onPlaybackStopped(()=>{epoch++;});
const keyFor=(text:string)=>`${pairFor(getCurrentProfile().id)?.id??'local'}:${text}`;
const status=(text:string)=>{const element=document.getElementById('narration-status');if(element)element.textContent=text;};
export async function warmNarration(text:string):Promise<string|null> {
    const pair=pairFor(getCurrentProfile().id),key=keyFor(text);
    if(clips.has(key))return clips.get(key)!;
    if(pending.has(key))return pending.get(key)!;
    if(!pair||accessSession?.legacy)return null;
    const work=(async()=>{
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('marin-realtime21-v1:'+text));
        const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
        const cacheKey=`/narration-cache/${pair.id}/${hash}`;
        const cache=await caches.open('bsharp-narration-v1');
        let response=await cache.match(cacheKey);
        if(!response&&navigator.onLine) {
            let job=await api('/api/ai/job','POST',{kind:'speech',profile_id:pair.id,text});
            const started=Date.now();
            while(job.status==='running'&&Date.now()-started<100000) {
                await new Promise(resolve=>setTimeout(resolve,1000));job=await api('/api/ai/job/'+job.id);
            }
            if(job.status!=='done'||!job.result?.audio)return null;
            const downloaded=await fetch('/api/ai/media/'+job.result.audio,{credentials:'same-origin'});
            if(!downloaded.ok)return null;
            await cache.put(cacheKey,downloaded.clone());response=downloaded;
        }
        if(!response)return null;
        const url=URL.createObjectURL(await response.blob());clips.set(key,url);return url;
    })().catch(()=>null).finally(()=>pending.delete(key));
    pending.set(key,work);return work;
}
export function speakNarration(text:string):void {
    stopPlayback();const requestEpoch=epoch,key=keyFor(text);
    const play=(url:string)=>{
        if(epoch!==requestEpoch||document.hidden)return;
        status('');playMedia(audioUrlElem(url),()=>{},()=>status('Voice is ready. Tap its speaker again to play.'));
    };
    const ready=clips.get(key);
    if(ready){play(ready);return;}
    status('Getting the OpenAI story voice ready…');
    void warmNarration(text).then(url=>{
        if(epoch!==requestEpoch)return;
        if(url)play(url);
        else status('Voice unavailable. You can keep playing; a grown-up can enable AI for this child in Invitations.');
    });
}
