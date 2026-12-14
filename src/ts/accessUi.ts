import { learningSummary, nextItem } from './learning';
import QRCode from 'qrcode';
import { accessSession,api,wrapProfileKey } from './access';
import { ensurePair, pairFor } from './sync';
import { STATE,getCurrentProfile } from './state';
export function initAccessUi():void {
    const open=document.getElementById('open-access')!;
    if(accessSession?.legacy){open.hidden=true;return;}
    const dialog=document.getElementById('access-dialog') as HTMLDialogElement;
    const status=document.getElementById('access-admin-status')!;
    const requests=document.getElementById('access-requests')!;
    const grants=document.getElementById('access-grants')!;
    const input=document.getElementById('invitation-link') as HTMLTextAreaElement;
    const output=document.getElementById('invitation-output')!;
    const fail=(error:unknown)=>status.textContent=(error as Error).message;
    const selectedChildren=new Map<string,string>();
    const nameFor=(id:string)=>Object.values(STATE.profiles).find(p=>pairFor(p.id)?.id===id)?.name??'Shared child';
    async function refresh() {
        if(!dialog.open)return;
        const [pending,shared]=await Promise.all([api('/api/access/requests'),api('/api/access/grants')]);
        requests.replaceChildren();grants.replaceChildren();
        for(const r of pending.requests) {
            const row=document.createElement('div');row.className='access-request';
            const text=document.createElement('p');text.textContent=`${r.label} · ${r.phrase} · ${r.kind==='account'?'Independent account':r.profile_id?nameFor(r.profile_id):'Choose a child to share'}`;
            row.append(text);
            const choose=document.createElement('select');choose.setAttribute('aria-label','Child to share');
            if(r.kind==='sync'&&!r.profile_id) {for(const profile of Object.values(STATE.profiles))choose.add(new Option(profile.name,String(profile.id)));choose.value=selectedChildren.get(r.id)??String(getCurrentProfile().id);choose.onchange=()=>selectedChildren.set(r.id,choose.value);row.append(choose);}
            for(const approve of [true,false]) {
                const button=document.createElement('button');button.textContent=approve?'Approve':'Decline';
                button.onclick=async()=>{
                    button.disabled=true;
                    try {
                        let envelope,profileId=r.profile_id;
                        if(approve&&r.kind==='sync') {
                            const profile=r.profile_id?Object.values(STATE.profiles).find(p=>pairFor(p.id)?.id===r.profile_id):STATE.profiles[Number(choose.value)];
                            if(!profile)throw new Error('Open this request on the device holding this child’s profile key.');
                            const pair=await ensurePair(profile.id);profileId=pair.id;
                            envelope=await wrapProfileKey(r.public_key,{id:pair.id,token:pair.token,key:pair.key});
                        }
                        await api('/api/access/request/'+r.id,'POST',{approve,envelope,profile_id:profileId});await refresh();
                        status.textContent=approve?'Approved. The other device can now continue.':'Request declined.';
                    } catch(e){fail(e);button.disabled=false;}
                };row.append(button);
            }
            requests.append(row);
        }
        if(!pending.requests.length)requests.textContent='No requests waiting for approval.';
        for(const g of shared.grants) if(g.device_id!==accessSession?.device_id) {
            const row=document.createElement('div');row.className='access-request';
            const text=document.createElement('p');text.textContent=`${nameFor(g.profile_id)} · ${g.label}`;
            const button=document.createElement('button');button.textContent='Disconnect this device';button.onclick=async()=>{try{await api('/api/access/revoke','POST',g);await refresh();}catch(e){fail(e);}};
            row.append(text,button);grants.append(row);
        }
    }
    const ai=document.getElementById('ai-enabled') as HTMLInputElement;
    const aiStatus=document.getElementById('ai-config-status')!;
    open.onclick=()=>{
        const summary=learningSummary(getCurrentProfile().learning);
        document.getElementById('learning-report')!.textContent=`Recent first answers: ${summary.first_correct} / ${summary.attempts}. Story visits completed: ${summary.chapters}. These are chord-recognition results, not an absolute-pitch assessment.`;
        dialog.showModal();void refresh().catch(fail);
        const pair=pairFor(getCurrentProfile().id); ai.checked=false;
        ai.disabled=!!pair && !accessSession?.profiles.some(p=>p.profile_id===pair.id&&p.role==='owner');
        if(pair)void api('/api/ai/settings/'+pair.id).then(s=>{ai.checked=s.enabled;aiStatus.textContent=s.available?'Generated stories and pictures use this child’s name, choices, and practice summary. Device voices read the story aloud.':'Authored stories are ready. Live AI awaits the server’s key, child-data settings, and generation allowance.';}).catch(()=>{});
    };
    ai.onchange=async()=>{
        try {const pair=await ensurePair(getCurrentProfile().id);await api('/api/ai/settings','POST',{profile_id:pair.id,enabled:ai.checked});aiStatus.textContent=ai.checked?'Personalization enabled when the server is configured.':'Using authored stories and keepsakes.';}
        catch(e){ai.checked=false;fail(e);}
    };
    document.getElementById('close-access')!.onclick=()=>dialog.close();
    const account=document.getElementById('invite-account')!;account.hidden=!accessSession?.can_invite;
    async function invite(profile:boolean) {
        try {
            const pair=profile?await ensurePair(getCurrentProfile().id):null;
            const data=await api('/api/access/invite','POST',pair?{profile_id:pair.id}:{});
            const url=new URL('/access.html',location.origin);url.hash=new URLSearchParams({invite:data.code,kind:profile?'sync':'account',account:data.account?'1':'0'}).toString();
            input.value=url.href;output.hidden=false;
            await QRCode.toCanvas(document.getElementById('invitation-qr') as HTMLCanvasElement,url.href,{margin:4,scale:5});
            status.textContent=profile?`Share only ${getCurrentProfile().name}. Match the request code before approving.`:'Scan to request an independent account or share a child. You choose and approve the access here.';
        }catch(e){fail(e);}
    }
    account.onclick=()=>void invite(false);
    document.getElementById('invite-profile')!.onclick=()=>void invite(true);
    document.getElementById('copy-invitation')!.onclick=async()=>{try{await navigator.clipboard.writeText(input.value);status.textContent='Invitation copied.';}catch{input.focus();input.select();}};
    setInterval(()=>{if(!document.hidden)void refresh().catch(fail);},3000);
}
