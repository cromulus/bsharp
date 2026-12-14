import { api, accessSession } from './access';
import { STATE, STATE_KEY, SESSION_HISTORY_KEY, getSessionHistory } from './state';
import { AppState, SessionStats } from './types';
import { ProfileTransfer, parseProfileTransfer, transferFile } from './transfer';
import { mergeProgress } from './syncMerge';
import { getChildStage } from './childUi';

export const SYNC_PREFIX = '#bsharp-sync=1.';
const KEY = 'bsharp_sync_v1';
const JOURNAL = 'bsharp_sync_transaction_v1';
type History = Record<string, Record<string, SessionStats[]>>;
type Pending = { operation: string; revision: number; data: string; snapshot: ProfileTransfer };
export type Pair = { id: string; token: string; key: string };
type Binding = Pair & { revision: number; base: ProfileTransfer; pending?: Pending };
type Bindings = Record<string, Binding>;
export type IncomingPair = { pair: Pair; revision: number; snapshot: ProfileTransfer };
let running = false;
let refresh: () => void = () => {};

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const bindings = (): Bindings => JSON.parse(localStorage.getItem(KEY) ?? '{}');
const saveBindings = (value: Bindings) => localStorage.setItem(KEY, JSON.stringify(value));
const status = (text: string) => {
    const element = document.getElementById('profile-sync-status');
    if (element) element.textContent = text;
};
function encode(bytes: Uint8Array): string {
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decode(text: string): Uint8Array<ArrayBuffer> {
    return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}
async function cryptKey(key: string): Promise<CryptoKey> {
    return crypto.subtle.importKey('raw', decode(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function encrypt(snapshot: ProfileTransfer, key: string): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptKey(key), new TextEncoder().encode(transferFile(snapshot)));
    const data = `${encode(iv)}.${encode(new Uint8Array(bytes))}`;
    if (data.length > 4 * 1024 * 1024 - 2048) throw new Error('This profile is too large for automatic sync. Save a profile transfer file to keep its full history.');
    return data;
}
async function decrypt(data: string, key: string): Promise<ProfileTransfer> {
    const [iv, body, extra] = data.split('.');
    if (extra || !iv || !body || data.length > 4 * 1024 * 1024) throw new Error('Invalid synced progress.');
    const decoded = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv) }, await cryptKey(key), decode(body));
    return canonical(parseProfileTransfer(new TextDecoder().decode(decoded)));
}
function canonical(snapshot: ProfileTransfer): ProfileTransfer {
    const result = JSON.parse(JSON.stringify(snapshot, (_key, value) => {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
        }
        return value;
    })) as ProfileTransfer;
    result.profile.id = 0; // Browser-local IDs must never change another browser's profile mapping.
    return result;
}
function capture(id: number): ProfileTransfer {
    const profile = STATE.profiles[id];
    if (!profile) throw new Error('This profile no longer exists.');
    return canonical({ profile, history: getSessionHistory()[id] ?? {} });
}

/** Recover all three storage keys together after a quota failure or interrupted write. */
export function recoverSyncTransaction(): void {
    const raw = localStorage.getItem(JOURNAL);
    if (!raw) return;
    const transaction = JSON.parse(raw);
    for (const key of [STATE_KEY, SESSION_HISTORY_KEY, KEY]) {
        if (typeof transaction[key] !== 'string') throw new Error('Invalid sync recovery data.');
    }
    for (const key of [STATE_KEY, SESSION_HISTORY_KEY, KEY]) localStorage.setItem(key, transaction[key]);
    localStorage.removeItem(JOURNAL);
}
function commit(state: AppState, history: History, pairs: Bindings): void {
    const previous = Object.fromEntries([STATE_KEY, SESSION_HISTORY_KEY, KEY].map(key => [key, localStorage.getItem(key)]));
    localStorage.setItem(JOURNAL, JSON.stringify({ [STATE_KEY]: JSON.stringify(state),
        [SESSION_HISTORY_KEY]: JSON.stringify(history), [KEY]: JSON.stringify(pairs) }));
    try { recoverSyncTransaction(); }
    catch (error) {
        try {
            for (const [key, value] of Object.entries(previous)) {
                if (localStorage.getItem(key) === value) continue;
                if (value === null) localStorage.removeItem(key);
                else localStorage.setItem(key, value);
            }
            localStorage.removeItem(JOURNAL);
        } catch { /* Keep the journal for recovery before the next app load. */ }
        throw error;
    }
}
function apply(id: number, snapshot: ProfileTransfer, pairs: Bindings): void {
    const profile = { ...clone(snapshot.profile), id };
    const nextState = { ...STATE, profiles: { ...STATE.profiles, [id]: profile } };
    if (STATE.current_profile === id) nextState.current_chord = profile.current_chord;
    const history: History = { ...getSessionHistory(), [id]: clone(snapshot.history) };
    commit(nextState, history, pairs);
    STATE.profiles[id] = profile;
    STATE.current_chord = nextState.current_chord;
    getSessionHistory()[id] = history[id];
    if (STATE.current_profile === id) refresh();
}
function safeToApply(): boolean {
    const adventure = document.getElementById('adventure-dialog') as HTMLDialogElement | null;
    const journey = document.getElementById('journey-dialog') as HTMLDialogElement | null;
    const transfer = document.getElementById('transfer-dialog') as HTMLDialogElement | null;
    return !journey?.open && !adventure?.open && !transfer?.open && ['ready', 'complete'].includes(getChildStage());
}
async function request(path: string, method = 'GET', token?: string, body?: unknown): Promise<any> {
    const response = await fetch(path, { method, cache: 'no-store', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000) });
    if (response.status === 404) throw new Error('Pairing is unavailable. Keep this profile and pair it again.');
    if (![200, 201, 409].includes(response.status)) throw new Error('Sync is unavailable. Progress is saved here; it will retry.');
    return { ...(await response.json()), conflict: response.status === 409 };
}

export function isPaired(id: number): boolean { return !!bindings()[id]; }

export function pairFor(id:number):Pair|undefined { return bindings()[id]; }
export async function ensurePair(id:number):Promise<Pair> {
    let pair=bindings()[id];
    if(pair) {
        if(!accessSession?.legacy && !accessSession?.profiles.some(p=>p.profile_id===pair.id)) {
            await api('/api/access/claim','POST',{profile_id:pair.id,token:pair.token});
            if(accessSession)accessSession.profiles.push({profile_id:pair.id,role:'owner'});
        }
        return pair;
    }
    for(const run of Object.values(STATE.profiles[id].adventures?.runs??{}))run!.id??=crypto.randomUUID();
    const snapshot=capture(id),key=encode(crypto.getRandomValues(new Uint8Array(32)));
    const result=await request('api/sync','POST',undefined,{data:await encrypt(snapshot,key)});
    pair={id:result.id,token:result.token,key,revision:result.revision,base:snapshot};
    const all=bindings();all[id]=pair;commit(STATE,getSessionHistory(),all);
    if(accessSession)accessSession.profiles.push({profile_id:pair.id,role:'owner'});
    return pair;
}
export async function createPairLink(id:number,address:string):Promise<string> {
    const base=new URL(address);
    if(base.origin!==location.origin||base.pathname!==location.pathname)throw new Error('Use this BSharp address for browser sync.');
    const pair=await ensurePair(id);
    if(accessSession?.legacy) {base.hash=`${SYNC_PREFIX}${pair.id}.${pair.token}.${pair.key}`;return base.href;}
    const invitation=await api('/api/access/invite','POST',{profile_id:pair.id});
    const url=new URL('/access.html',location.origin);
    url.hash=new URLSearchParams({invite:invitation.code,kind:'sync',account:invitation.account?'1':'0'}).toString();
    return url.href;
}

export async function readPairLink(text: string): Promise<IncomingPair> {
    const url = new URL(text, location.href);
    if (url.origin !== location.origin || url.pathname !== location.pathname || !url.hash.startsWith(SYNC_PREFIX)) throw new Error('Open this pairing link at the same BSharp web address.');
    const parts = url.hash.slice(SYNC_PREFIX.length).split('.');
    if (parts.length !== 3 || !/^[a-f0-9]{32}$/.test(parts[0]) || parts.slice(1).some(p => !/^[A-Za-z0-9_-]{43}$/.test(p))) throw new Error('Invalid pairing link.');
    const pair = { id: parts[0], token: parts[1], key: parts[2] };
    const result = await request(`api/sync/${pair.id}`, 'GET', pair.token);
    return { pair, revision: result.revision, snapshot: await decrypt(result.data, pair.key) };
}

export function importPair(state: AppState, history: History, incoming: IncomingPair | null): void {
    const id = state.current_profile;
    const all = bindings();
    if (incoming) {
        const duplicate = Object.entries(all).find(([other, b]) => b.id === incoming.pair.id && Number(other) !== id);
        if (duplicate) throw new Error('This browser already has that paired profile. Close this preview and select it.');
        all[id] = { ...incoming.pair, revision: incoming.revision, base: incoming.snapshot };
    } else delete all[id];
    commit(state, history, all);
}

export function disconnectPair(id: number): void {
    const all = bindings();
    delete all[id];
    saveBindings(all);
    status('This browser is disconnected. Its progress is still saved here.');
}

async function syncProfile(id: number): Promise<void> {
    let all = bindings(), binding = all[id];
    if (!binding || !STATE.profiles[id]) return;
    const local = capture(id);
    if (!binding.pending && !same(local, binding.base)) {
        const pending = { operation: crypto.randomUUID(), revision: binding.revision, snapshot: local, data: await encrypt(local, binding.key) };
        all = bindings();
        if (!all[id] || all[id].id !== binding.id) return;
        binding = all[id] = { ...binding, pending };
        saveBindings(all); // Durable outbox before the request: retry exactly this operation after a lost response.
    }
    const pending = binding.pending;
    const result = pending
        ? await request(`api/sync/${binding.id}`, 'PUT', binding.token, { operation: pending.operation, revision: pending.revision, data: pending.data })
        : await request(`api/sync/${binding.id}`, 'GET', binding.token);
    // Preserve an in-flight response until a safe point by retaining the durable outbox.
    if (!safeToApply()) return;
    all = bindings();
    if (!all[id] || all[id].id !== binding.id || !STATE.profiles[id]) return;
    if (!pending && result.revision === binding.revision) return;
    const remote = await decrypt(result.data, binding.key);
    if (!safeToApply()) return;
    // Accepted retries may return later writes from another browser. They already
    // include the sent snapshot, so use that snapshot as the common ancestor.
    const ancestor = pending && result.accepted ? pending.snapshot : binding.base;
    const merged = mergeProgress(ancestor, capture(id), remote);
    all[id] = { ...binding, revision: result.revision, base: remote };
    delete all[id].pending;
    apply(id, merged, all);
}

export async function syncNow(): Promise<void> {
    if (running || !STATE) return;
    const ids = Object.keys(bindings()).filter(id => !!STATE.profiles[Number(id)]);
    if (!ids.length) return;
    if (!navigator.onLine) { status('Offline · progress is saved here and will sync when connected.'); return; }
    if (!safeToApply()) { status('Paired · syncing resumes when this activity closes or practice finishes.'); return; }
    running = true;
    try {
        const work = async () => {
            for (const id of ids) await syncProfile(Number(id));
            const current = bindings();
            const pending = ids.some(id => current[id]?.pending || !same(capture(Number(id)), current[id]?.base));
            status(pending ? 'Syncing changes…' : 'Synced · paired browsers are up to date.');
        };
        if (navigator.locks) await navigator.locks.request('bsharp-profile-sync', work);
        else await work();
    } catch (error) {
        status(error instanceof Error ? error.message : 'Sync will retry. Progress is saved here.');
    } finally { running = false; }
}

export function initSync(onRefresh: () => void): void {
    refresh = onRefresh;
    setInterval(() => { if (!document.hidden) void syncNow(); }, 2500);
    window.addEventListener('online', () => void syncNow());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void syncNow(); });
    document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', () => void syncNow()));
    void syncNow();
}
