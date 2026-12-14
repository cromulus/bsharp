import { describe, it, expect } from 'vitest';
import { parseBackup } from '../../src/ts/backup';
import { createTransferLink, parseTransferLink, parseProfileTransfer, buildTransferredState, transferFile } from '../../src/ts/transfer';

const stats = { current_chord: 'yellow', start_time: 1, updated_time: 2, correct: 1, identifications: 2, confusion_matrix: { red: { yellow: 1 } }, done: false };
const profile = parseBackup(JSON.stringify({ state: { profiles: { 101: { id: 101, name: 'Zoë 🎵', icon: 'fa-star', stats, current_chord: 'yellow' } } } })).profiles[0];
const transfer = { profile, history: { yellow: [profile.stats] } };
const state = { profiles: { 101: { ...profile, name: 'Existing' }, 102: { ...profile, id: 102, name: 'Other' } }, current_profile: 101, current_chord: 'yellow' };
const history = { 101: { blue: [{ ...profile.stats, current_chord: 'blue' }] }, 102: { yellow: [profile.stats] } };

describe('profile transfer', () => {
    it('carries Unicode names, settings, results and full history through a URL fragment', async () => {
        const link = await createTransferLink(transfer, 'https://example.com/practice/?old=1#old');
        expect(link).toMatch(/^https:\/\/example.com\/practice\/#bsharp-transfer=1\./);
        const received = await parseTransferLink(link);
        expect(received.profile.name).toBe('Zoë 🎵');
        expect(received.history.yellow[0].confusion_matrix.red.yellow).toBe(1);
        expect(received.profile.target_number).toBe(25);
    });
    it('allocates a new ID without changing either existing profile or history', () => {
        const result = buildTransferredState(state, history, transfer, null, 'New child');
        expect(result.state.current_profile).toBe(103);
        expect(result.state.profiles[103].name).toBe('New child');
        expect(result.history[103].yellow[0].identifications).toBe(2);
        expect(result.state.profiles[101]).toEqual(state.profiles[101]);
        expect(result.history[101]).toEqual(history[101]);
        expect(Object.keys(state.profiles)).toHaveLength(2);
        expect(() => buildTransferredState(state, history, transfer, null, ' existing ')).toThrow(/name/i);
    });
    it('replaces only the selected profile, retaining its identity and removing its old history', () => {
        const result = buildTransferredState(state, history, transfer, 101);
        expect(result.state.profiles[101].name).toBe('Existing');
        expect(result.history[101].blue).toBeUndefined();
        expect(result.history[101].yellow[0].correct).toBe(1);
        expect(result.state.profiles[102]).toEqual(state.profiles[102]);
        expect(result.history[102]).toEqual(history[102]);
        expect(() => buildTransferredState(state, history, transfer, 999)).toThrow();
    });
    it('rejects malformed, unsupported, truncated and over-size links', async () => {
        await expect(parseTransferLink('#bsharp-transfer=2.bad')).rejects.toThrow();
        await expect(parseTransferLink('#bsharp-transfer=1.%')).rejects.toThrow();
        await expect(parseTransferLink('#bsharp-transfer=1.' + 'a'.repeat(100001))).rejects.toThrow();
        const link = await createTransferLink(transfer, 'https://example.com/');
        await expect(parseTransferLink(link.slice(0, -10))).rejects.toThrow();
    });
    it('bounds decompressed data even when a small QR payload expands enormously', async () => {
        const compressed = new Uint8Array(await new Response(new Blob(['x'.repeat(10 * 1024 * 1024 + 1)]).stream()
            .pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
        const encoded = Buffer.from(compressed).toString('base64url');
        await expect(parseTransferLink('#bsharp-transfer=1.' + encoded)).rejects.toThrow(/10 MB/);
    });
    it('validates file transfers and rejects multiple profiles or invalid history before import', () => {
        expect(parseProfileTransfer(transferFile(transfer)).history.yellow[0].correct).toBe(1);
        const file = JSON.parse(transferFile(transfer));
        file.state.profiles[102] = { ...profile, id: 102 };
        expect(() => parseProfileTransfer(JSON.stringify(file))).toThrow();
        expect(() => parseProfileTransfer(transferFile({ ...transfer, history: { yellow: [{ ...profile.stats, correct: 999 }] } }))).toThrow();
    });
});
