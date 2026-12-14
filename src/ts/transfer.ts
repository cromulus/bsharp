import { parseBackup } from './backup';
import { AppState, Profile, SessionStats } from './types';

export const TRANSFER_PREFIX = '#bsharp-transfer=';
export const MAX_QR_LENGTH = 2200;
const MAX_LINK_DATA = 100000;
export const MAX_TRANSFER_BYTES = 10 * 1024 * 1024;
type History = Record<string, Record<string, SessionStats[]>>;
export interface ProfileTransfer { profile: Profile; history: Record<string, SessionStats[]> }

export function transferFile(transfer: ProfileTransfer): string {
    const p = transfer.profile;
    return JSON.stringify({ transfer_version: 1, format_version: 1,
        state: { profiles: { [p.id]: p }, current_profile: p.id, current_chord: p.current_chord },
        history: { [p.id]: transfer.history },
    });
}

export function parseProfileTransfer(text: string): ProfileTransfer {
    if (new TextEncoder().encode(text).length > MAX_TRANSFER_BYTES) throw new Error('Transfer must be smaller than 10 MB.');
    const parsed = parseBackup(text);
    if (JSON.parse(text).transfer_version !== 1) throw new Error('Unsupported profile transfer version.');
    if (parsed.profiles.length !== 1) throw new Error('Choose a single-profile transfer file.');
    const profile = parsed.profiles[0];
    return { profile, history: parsed.history[profile.id] ?? {} };
}

export async function createTransferLink(transfer: ProfileTransfer, base: string): Promise<string> {
    const url = new URL(base);
    if (!/^https?:$/.test(url.protocol)) throw new Error('Enter the HTTPS address where you use BSharp in a browser.');
    url.search = '';
    url.hash = '';
    const text = transferFile(transfer);
    parseProfileTransfer(text);
    if (typeof CompressionStream === 'undefined') throw new Error('This browser cannot create QR transfers. Use the transfer file below.');
    const compressed = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    let binary = '';
    for (const byte of compressed) binary += String.fromCharCode(byte);
    const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    if (encoded.length > MAX_LINK_DATA) throw new Error('This history is too large for a transfer link. Use the transfer file below.');
    return `${url.href}${TRANSFER_PREFIX}1.${encoded}`;
}

export async function parseTransferLink(link: string): Promise<ProfileTransfer> {
    const hash = link.slice(link.indexOf('#'));
    if (!hash.startsWith(`${TRANSFER_PREFIX}1.`)) throw new Error('Unsupported transfer link.');
    const encoded = hash.slice(TRANSFER_PREFIX.length + 2);
    if (!encoded.length || encoded.length > MAX_LINK_DATA || !/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error('Invalid or oversized transfer link.');
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read QR transfers. Use a transfer file instead.');
    const bytes = Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            length += value.length;
            if (length > MAX_TRANSFER_BYTES) throw new Error('Transfer expands beyond 10 MB.');
            chunks.push(value);
        }
    } finally { await reader.cancel().catch(() => {}); }
    const output = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
    return parseProfileTransfer(new TextDecoder('utf-8', { fatal: true }).decode(output));
}

export function buildTransferredState(current: AppState, existingHistory: History, incoming: ProfileTransfer,
    targetId: number | null, newName = incoming.profile.name): { state: AppState; history: History } {
    // Validate again at the write boundary, and detach all imported objects.
    const transfer = parseProfileTransfer(transferFile(incoming));
    const state = JSON.parse(JSON.stringify(current)) as AppState;
    const history = JSON.parse(JSON.stringify(existingHistory)) as History;
    let id: number;
    let name: string;
    let icon = transfer.profile.icon;
    if (targetId === null) {
        id = 101;
        while (Object.hasOwnProperty.call(state.profiles, id)) id++;
        name = newName.trim();
        if (!name || name.length > 100 || Object.values(state.profiles).some(p => p.name.toLowerCase() === name.toLowerCase())) {
            throw new Error('Choose a unique profile name of 1–100 characters.');
        }
    } else {
        if (!Object.hasOwnProperty.call(state.profiles, targetId)) throw new Error('The selected profile no longer exists.');
        id = targetId;
        name = state.profiles[id].name;
        icon = state.profiles[id].icon;
    }
    state.profiles[id] = { ...transfer.profile, id, name, icon };
    history[id] = transfer.history;
    state.current_profile = id;
    state.current_chord = transfer.profile.current_chord;
    return { state, history };
}
