import { describe, expect, it } from 'vitest';
import { mergeProgress } from '../../src/ts/syncMerge';
import { loadState, newProfile } from '../../src/ts/state';
import type { ProfileTransfer } from '../../src/ts/transfer';

function initial(): ProfileTransfer {
    loadState();
    const profile = newProfile('Player', 'fa-star', 101);
    profile.stats.start_time = 100;
    profile.stats.updated_time = 100;
    profile.adventures = { completions: {}, runs: {}, completion_ids: {} };
    return { profile, history: {} };
}

describe('paired profile convergence', () => {
    it('keeps independent answers made offline even when both browsers have identical totals', () => {
        const base = initial(), left = structuredClone(base), right = structuredClone(base);
        for (const side of [left, right]) {
            side.profile.stats.correct = side.profile.stats.identifications = 1;
            side.profile.stats.confusion_matrix = { red: { red: 1 } };
        }
        const result = mergeProgress(base, left, right);
        expect(result.profile.stats.identifications).toBe(2);
        expect(result.profile.stats.correct).toBe(2);
        expect(result.profile.stats.confusion_matrix.red.red).toBe(2);
        expect(result.history.yellow).toHaveLength(1);
        expect(result.history.yellow[0].identifications).toBe(2);
    });

    it('preserves a newer local session and an older remote session together', () => {
        const base = initial(), left = structuredClone(base), right = structuredClone(base);
        left.profile.stats.start_time = 200;
        left.profile.stats.sync_id = 'new-session';
        left.profile.stats.identifications = 2;
        right.profile.stats.identifications = 3;
        const merged = mergeProgress(base, left, right);
        expect(merged.profile.stats.start_time).toBe(200);
        expect(merged.history.yellow.map(s => [s.start_time, s.identifications])).toEqual([[100, 3], [200, 2]]);
    });

    it('merges different preferences and does not count an acknowledged write twice', () => {
        const base = initial(), sent = structuredClone(base), remote = structuredClone(base);
        sent.profile.stats.identifications = 2;
        remote.profile.stats.identifications = 5; // Includes the acknowledged two.
        remote.profile.current_instrument = 'guitar_nylon';
        const current = structuredClone(sent);
        current.profile.stats.identifications = 3;
        current.profile.name = 'New name';
        const merged = mergeProgress(sent, current, remote);
        expect(merged.profile.stats.identifications).toBe(6);
        expect(merged.profile.current_instrument).toBe('guitar_nylon');
        expect(merged.profile.name).toBe('New name');
    });

    it('deduplicates the same completed adventure and keeps different completed runs', () => {
        const base = initial(), left = structuredClone(base), right = structuredClone(base);
        left.profile.adventures!.completions.cat = 2;
        left.profile.adventures!.completion_ids = { cat: ['shared', 'left'] };
        right.profile.adventures!.completions.cat = 2;
        right.profile.adventures!.completion_ids = { cat: ['shared', 'right'] };
        const merged = mergeProgress(base, left, right);
        expect(merged.profile.adventures!.completions.cat).toBe(3);
        expect(merged.profile.adventures!.completion_ids!.cat).toEqual(['left', 'right', 'shared']);
    });
});
