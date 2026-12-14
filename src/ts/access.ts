export interface AccessSession { legacy?:boolean;device_id:string;account:boolean;can_invite:boolean;profiles:{profile_id:string;role:string}[] }
export let accessSession:AccessSession|null=null;
export async function api(path:string,method='GET',body?:unknown):Promise<any> {
    const response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
    const data=await response.json().catch(()=>({error:'Service unavailable. Please try again.'}));
    if(!response.ok) throw new Error(data.error??'Request could not be completed.');
    return data;
}
export async function verifyAccess():Promise<boolean> {
    try {
        const response=await fetch('/api/access/session',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(10000)});
        if(response.ok) {
            accessSession=await response.json(); localStorage.setItem('bsharp_access_receipt',JSON.stringify(accessSession)); return true;
        }
        if(response.status===401||response.status===403) localStorage.removeItem('bsharp_access_receipt');
    } catch {
        const cached=localStorage.getItem('bsharp_access_receipt');
        if(cached) { accessSession=JSON.parse(cached); return true; }
    }
    location.replace('/access.html'); return false;
}
export const encodeBytes=(data:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(data)));
export const decodeBytes=(data:string)=>Uint8Array.from(atob(data),c=>c.charCodeAt(0));
export async function wrapProfileKey(publicKey:string,value:unknown):Promise<string> {
    const key=await crypto.subtle.importKey('spki',decodeBytes(publicKey),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
    return encodeBytes(await crypto.subtle.encrypt({name:'RSA-OAEP'},key,new TextEncoder().encode(JSON.stringify(value))));
}
