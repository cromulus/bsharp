import { api, encodeBytes, decodeBytes } from './access';
const status=document.getElementById('access-status')!;
const form=document.getElementById('access-form') as HTMLFormElement;
const params=new URLSearchParams(location.hash.slice(1));
const invite=params.get('invite');
const recover=params.get('recover');
if(location.hash) history.replaceState(null,'',location.pathname);
const label=document.getElementById('device-label') as HTMLInputElement;
const kind=document.getElementById('access-kind') as HTMLSelectElement;
if(params.get('kind')==='sync') kind.value='sync';
if(params.get('account')==='0') kind.querySelector('option[value="account"]')?.remove();
let busy=false;
async function finishRequest() {
    const raw=localStorage.getItem('bsharp_access_pending');
    if(!raw) return;
    const pending=JSON.parse(raw);
    const result=await api('/api/access/request/'+pending.id);
    if(result.status==='approved') {
        if(result.kind==='sync') {
            const key=await crypto.subtle.importKey('jwk',pending.privateKey,{name:'RSA-OAEP',hash:'SHA-256'},false,['decrypt']);
            const plain=await crypto.subtle.decrypt({name:'RSA-OAEP'},key,decodeBytes(result.envelope));
            const pair=JSON.parse(new TextDecoder().decode(plain));
            if(pair.id!==result.profile_id) throw new Error('The approved profile does not match. Ask for a new invitation.');
            localStorage.setItem('bsharp_approved_pair',JSON.stringify(pair));
        }
        localStorage.removeItem('bsharp_access_pending'); location.replace('/');
    } else {
        status.textContent=result.status==='pending'?`Waiting for approval. Show this code to the inviter: ${result.phrase}`:`This request was ${result.status}. Scan a new QR to try again.`;
        if(result.status!=='pending') localStorage.removeItem('bsharp_access_pending');
    }
}
form.addEventListener('submit',async event=>{
    event.preventDefault(); if(busy) return; busy=true;
    (form.querySelector('button') as HTMLButtonElement).disabled=true;
    try {
        if(recover) { await api('/api/access/recover','POST',{code:recover,label:label.value}); location.replace('/'); return; }
        if(!invite) throw new Error('Scan an invitation QR from someone who already has access.');
        const keys=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['encrypt','decrypt']);
        const privateKey=await crypto.subtle.exportKey('jwk',keys.privateKey);
        const publicKey=encodeBytes(await crypto.subtle.exportKey('spki',keys.publicKey));
        const response=await api('/api/access/request','POST',{invite,kind:kind.value,label:label.value,public_key:publicKey});
        localStorage.setItem('bsharp_access_pending',JSON.stringify({id:response.id,privateKey}));
        form.hidden=true; await finishRequest();
    } catch(error) { status.textContent=(error as Error).message; }
    finally {busy=false;(form.querySelector('button') as HTMLButtonElement).disabled=false;}
});
if(recover) { kind.closest('label')!.hidden=true; document.getElementById('access-title')!.textContent='Connect your owner device'; form.hidden=false; }
else if(invite) {form.hidden=false;status.textContent='Your inviter must approve before access is granted.';}
else if(localStorage.getItem('bsharp_access_pending')) void finishRequest().catch(e=>status.textContent=e.message);
else void api('/api/access/session').then(()=>location.replace('/')).catch(()=>{});
setInterval(()=>{if(!document.hidden && localStorage.getItem('bsharp_access_pending')) void finishRequest().catch(e=>status.textContent=e.message);},2500);

window.addEventListener('hashchange',()=>{if(location.hash)location.reload();});
document.getElementById('open-invitation')!.onclick=()=>{
    try {
        const text=(document.getElementById('invitation-paste') as HTMLInputElement).value.trim();
        const url=new URL(text,location.origin);
        if(url.origin!==location.origin||url.pathname!=='/access.html'||!/^#(invite|recover)=/.test(url.hash))throw new Error('Paste an invitation from this BSharp site.');
        location.href=url.href;
    } catch(error){status.textContent=(error as Error).message;}
};

// Mobile browsers can overlay the keyboard without resizing the layout viewport.
// Keep both the focused field and its action inside the visible part of the page.
let keyboardFrame=0;
function keepFocusedFieldVisible() {
    const viewport=window.visualViewport;
    const top=viewport?.offsetTop??0;
    const height=viewport?.height??window.innerHeight;
    document.body.style.setProperty('--keyboard-inset',`${Math.max(0,window.innerHeight-height-top)}px`);
    cancelAnimationFrame(keyboardFrame);
    keyboardFrame=requestAnimationFrame(()=>{
        const focused=document.activeElement;
        if(!(focused instanceof HTMLInputElement||focused instanceof HTMLSelectElement))return;
        const target=focused.id==='invitation-paste'?document.getElementById('open-invitation')!:focused;
        const bottom=target.getBoundingClientRect().bottom;
        if(bottom>top+height-16)window.scrollBy(0,bottom-(top+height-16));
    });
}
window.visualViewport?.addEventListener('resize',keepFocusedFieldVisible);
window.visualViewport?.addEventListener('scroll',keepFocusedFieldVisible);
window.addEventListener('resize',keepFocusedFieldVisible);
document.addEventListener('focusin',keepFocusedFieldVisible);
keepFocusedFieldVisible();
