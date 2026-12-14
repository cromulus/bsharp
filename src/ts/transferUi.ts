import QRCode from 'qrcode';
import { createPairLink, disconnectPair, importPair, IncomingPair, isPaired, readPairLink, SYNC_PREFIX } from './sync';
import { STATE, STATE_KEY, SESSION_HISTORY_KEY, getCurrentProfile, getSessionHistory } from './state';
import { stopCurrentAudio } from './game';
import { ProfileTransfer, TRANSFER_PREFIX, MAX_QR_LENGTH, MAX_TRANSFER_BYTES, transferFile, parseProfileTransfer,
    createTransferLink, parseTransferLink, buildTransferredState } from './transfer';

export function initProfileTransfer(): void {
    const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
    const dialog = el<HTMLDialogElement>('transfer-dialog');
    const source = el<HTMLSelectElement>('transfer-source');
    const address = el<HTMLInputElement>('transfer-address');
    const target = el<HTMLSelectElement>('transfer-target');
    const name = el<HTMLInputElement>('transfer-name');
    const confirm = el<HTMLInputElement>('confirm-replace');
    const apply = el<HTMLButtonElement>('apply-transfer');
    const status = el('transfer-status');
    const link = el<HTMLTextAreaElement>('transfer-link');
    const canvas = el<HTMLCanvasElement>('transfer-qr');
    let pending: ProfileTransfer | null = null;
    let pendingPair: IncomingPair | null = null;
    let baseline: [string | null, string | null] | null = null;
    let generation = 0;
    const readStorage = (): [string | null, string | null] => [localStorage.getItem(STATE_KEY), localStorage.getItem(SESSION_HISTORY_KEY)];
    const fail = (error: unknown) => { status.textContent = `Could not transfer: ${error instanceof Error ? error.message : 'Please try again.'}`; };
    const show = () => { stopCurrentAudio(); if (!dialog.open) dialog.showModal(); };
    const clearOutput = () => {
        generation++;
        el('transfer-output').hidden = true;
        canvas.hidden = true;
        link.value = '';
        status.textContent = '';
    };
    const selected = (): ProfileTransfer => {
        const profile = STATE.profiles[Number(source.value)];
        if (!profile) throw new Error('Select a profile to send.');
        // Freeze a single profile and its history without exposing other profiles.
        return parseProfileTransfer(transferFile({ profile, history: getSessionHistory()[profile.id] ?? {} }));
    };
    const updateTarget = () => {
        const replacing = target.value !== 'new';
        el('transfer-name-row').hidden = replacing;
        el('transfer-replace-row').hidden = !replacing;
        const destination = STATE.profiles[Number(target.value)];
        el('transfer-replace-warning').textContent = replacing
            ? `Replace all progress and practice settings for “${destination.name}”. Keep this profile’s name and icon. This does not merge histories.` : '';
        apply.textContent = replacing ? 'Replace selected profile' : 'Create profile';
        apply.disabled = replacing && !confirm.checked;
    };
    const preview = (incoming: ProfileTransfer) => {
        baseline = readStorage();
        if ((baseline[0] !== null && baseline[0] !== JSON.stringify(STATE)) ||
            (baseline[1] !== null && baseline[1] !== JSON.stringify(getSessionHistory()))) {
            throw new Error('Progress changed in another window. Reload this app, then reopen the transfer.');
        }
        pending = incoming;
        el('transfer-send').hidden = true;
        el('transfer-receive').hidden = false;
        const sessions = Object.values(incoming.history).reduce((sum, list) => sum + list.length, 0);
        el('transfer-preview').textContent = `Receive “${incoming.profile.name}”: practice settings, current progress and ${sessions} saved sessions. Other profiles will be kept.${pendingPair ? ' These browsers will stay in sync, including future progress and stickers.' : ''}`;
        target.replaceChildren(new Option('Create a new profile', 'new'));
        for (const profile of Object.values(STATE.profiles)) target.add(new Option(`Replace ${profile.name}`, String(profile.id)));
        let suggestion = incoming.profile.name;
        let suffix = 2;
        const taken = (value: string) => Object.values(STATE.profiles).some(p => p.name.toLowerCase() === value.toLowerCase());
        while (taken(suggestion)) suggestion = `${incoming.profile.name.slice(0, 90)} (${suffix++})`;
        name.value = suggestion;
        confirm.checked = false;
        apply.hidden = false;
        status.textContent = '';
        updateTarget();
        target.focus();
    };
    const receive = async (read: () => Promise<ProfileTransfer | IncomingPair>) => {
        clearOutput();
        const request = generation;
        pending = null;
        pendingPair = null;
        apply.hidden = true;
        el('transfer-receive').hidden = true;
        status.textContent = 'Reading transfer…';
        show();
        try {
            const incoming = await read();
            if (request === generation && dialog.open) {
                pendingPair = 'snapshot' in incoming ? incoming : null;
                preview('snapshot' in incoming ? incoming.snapshot : incoming);
            }
        } catch (error) { if (request === generation && dialog.open) fail(error); }
    };

    el('open-transfer').addEventListener('click', () => {
        clearOutput();
        pending = null;
        pendingPair = null;
        el('transfer-send').hidden = false;
        el('transfer-receive').hidden = true;
        apply.hidden = true;
        source.replaceChildren();
        for (const profile of Object.values(STATE.profiles)) source.add(new Option(profile.name, String(profile.id)));
        source.value = String(getCurrentProfile().id);
        el('disconnect-sync').hidden = !isPaired(Number(source.value));
        address.value = /^https?:$/.test(location.protocol) ? `${location.origin}${location.pathname}` : '';
        el<HTMLTextAreaElement>('receive-transfer-link').value = '';
        el<HTMLInputElement>('receive-transfer-file').value = '';
        show();
    });
    source.addEventListener('change', () => { clearOutput(); el('disconnect-sync').hidden = !isPaired(Number(source.value)); });
    el('transfer-sync').addEventListener('change', clearOutput);
    el('disconnect-sync').addEventListener('click', () => {
        disconnectPair(Number(source.value));
        clearOutput();
        el('disconnect-sync').hidden = true;
        status.textContent = 'This browser is disconnected. Its saved progress is kept.';
    });
    address.addEventListener('input', clearOutput);
    target.addEventListener('change', () => { confirm.checked = false; updateTarget(); });
    confirm.addEventListener('change', updateTarget);
    el('close-transfer').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        // A close event can arrive after a new hash has already reopened the dialog.
        if (dialog.open) return;
        generation++; pending = null; pendingPair = null; baseline = null; link.value = ''; canvas.hidden = true;
    });

    el('generate-transfer').addEventListener('click', async () => {
        clearOutput();
        const request = generation;
        status.textContent = 'Creating transfer…';
        try {
            const snapshot = selected();
            const sync = el<HTMLInputElement>('transfer-sync').checked;
            const url = sync ? await createPairLink(Number(source.value), address.value) : await createTransferLink(snapshot, address.value);
            if (request !== generation || !dialog.open) return;
            link.value = url;
            el('transfer-output').hidden = false;
            const fits = url.length <= MAX_QR_LENGTH;
            if (fits) {
                // Integer module scaling and a white quiet zone keep the code crisp in both themes.
                await QRCode.toCanvas(canvas, url, { errorCorrectionLevel: 'M', margin: 4, scale: 5 });
                if (request !== generation || !dialog.open) return;
                canvas.hidden = false;
            }
            el('transfer-qr-help').textContent = fits
                ? (sync ? 'Scan on the other browser, request this profile, then approve it in Grown-ups → Invitations. Progress flows both ways. You can also paste this link into the installed web app.' : 'Scan with the other phone’s camera, then open the link and choose where to import. To receive in an installed app, paste the link in Transfer a profile there.')
                : 'This full history is too large for one QR code. Copy the link or save the profile transfer file; no history has been left out.';
            status.textContent = sync ? `Ready to pair “${snapshot.profile.name}”. Close this window when finished to resume automatic sync.` : `Ready to copy “${snapshot.profile.name}”. The original profile stays on this device.`;
            el('disconnect-sync').hidden = !isPaired(Number(source.value));
        } catch (error) { if (request === generation && dialog.open) fail(error); }
    });
    el('copy-transfer').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(link.value); status.textContent = 'Transfer link copied.'; }
        catch { link.focus(); link.select(); status.textContent = 'Select and copy the transfer link above.'; }
    });
    el('download-transfer').addEventListener('click', () => {
        try {
            const url = URL.createObjectURL(new Blob([transferFile(selected())], { type: 'application/json' }));
            const a = document.createElement('a');
            a.href = url; a.download = 'bsharp-profile-transfer.json';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            status.textContent = 'Send the file to the other device, then open Transfer a profile → Receive a profile transfer file.';
        } catch (error) { fail(error); }
    });
    el('receive-transfer-file').addEventListener('change', () => {
        const file = el<HTMLInputElement>('receive-transfer-file').files?.[0];
        if (!file) return;
        void receive(async () => {
            if (file.size > MAX_TRANSFER_BYTES) throw new Error('Transfer must be smaller than 10 MB.');
            return parseProfileTransfer(await file.text());
        });
    });
    el('read-transfer-link').addEventListener('click', () => {
        const text = el<HTMLTextAreaElement>('receive-transfer-link').value.trim();
        void receive(() => text.includes(SYNC_PREFIX) ? readPairLink(text) : parseTransferLink(text));
    });
    apply.addEventListener('click', () => {
        if (!pending || !baseline || (target.value !== 'new' && !confirm.checked)) return;
        try {
            const current = readStorage();
            if (current.some((value, index) => value !== baseline![index])) throw new Error('Progress changed while this preview was open. Close and reopen the transfer before importing.');
            const result = buildTransferredState(STATE, getSessionHistory(), pending, target.value === 'new' ? null : Number(target.value), name.value);
            // A durable journal makes profile, history and pairing one recoverable import.
            importPair(result.state, result.history, pendingPair);
            apply.disabled = true;
            location.reload();
        } catch (error) {
            fail(error);
        }
    });
    const readHash = () => {
        if (!location.hash.startsWith(TRANSFER_PREFIX) && !location.hash.startsWith(SYNC_PREFIX)) return;
        const hash = location.hash;
        // Clear profile data from the address bar before parsing, including on failure/cancel.
        history.replaceState(null, '', `${location.pathname}${location.search}`);
        el('transfer-send').hidden = true;
        void receive(() => hash.startsWith(SYNC_PREFIX) ? readPairLink(hash) : parseTransferLink(hash));
    };
    window.addEventListener('hashchange', readHash);
    const approved=localStorage.getItem('bsharp_approved_pair');
    if(approved) {
        const pair=JSON.parse(approved);
        localStorage.removeItem('bsharp_approved_pair');
        void receive(()=>readPairLink(`${location.origin}/${SYNC_PREFIX}${pair.id}.${pair.token}.${pair.key}`));
    } else readHash();
}
