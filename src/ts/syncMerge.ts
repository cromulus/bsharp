import { mergeLearning } from './learning';
import { AdventureBook, AdventureRun, GAME_IDS } from './adventures';
import { ProfileTransfer } from './transfer';
import { SessionStats, Tally } from './types';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const count = (base = 0, local = 0, remote = 0) => Math.max(base, local, remote, base + Math.max(0, local - base) + Math.max(0, remote - base));
const identity = (s: SessionStats) => s.sync_id ?? `${s.start_time}:${s.current_chord}`;

function tally(base: Tally | undefined, local: Tally, remote: Tally): Tally {
    const confusion_matrix: Tally['confusion_matrix'] = {};
    const matrices = [base?.confusion_matrix ?? {}, local.confusion_matrix, remote.confusion_matrix];
    for (const color of new Set(matrices.flatMap(m => Object.keys(m)))) {
        confusion_matrix[color] = {};
        for (const answer of new Set(matrices.flatMap(m => Object.keys(m[color] ?? {})))) {
            confusion_matrix[color][answer] = count(matrices[0][color]?.[answer], matrices[1][color]?.[answer], matrices[2][color]?.[answer]);
        }
    }
    return { correct: count(base?.correct, local.correct, remote.correct),
        identifications: count(base?.identifications, local.identifications, remote.identifications), confusion_matrix };
}

function session(base: SessionStats | undefined, local: SessionStats, remote: SessionStats): SessionStats {
    return { ...clone(remote), ...tally(base, local, remote), notes: tally(base?.notes, local.notes, remote.notes),
        updated_time: Math.max(local.updated_time, remote.updated_time), done: local.done || remote.done };
}

function sessions(value: ProfileTransfer): Map<string, SessionStats> {
    const result = new Map<string, SessionStats>();
    for (const item of [...Object.values(value.history).flat(), value.profile.stats]) {
        const old = result.get(identity(item));
        if (!old || item.identifications > old.identifications || item.updated_time >= old.updated_time) result.set(identity(item), item);
    }
    return result;
}

function run(base: AdventureRun | undefined, local: AdventureRun | undefined, remote: AdventureRun | undefined): AdventureRun | undefined {
    if (!local) return remote && clone(remote);
    if (!remote) return clone(local);
    const same = local.id && remote.id ? local.id === remote.id : equal(local.rounds, remote.rounds);
    if (!same) return clone(equal(base, local) ? remote : local);
    if (local.step !== remote.step) return clone(local.step > remote.step ? local : remote);
    const result = clone(local);
    result.found = local.game === 'bubbles' ? [...new Set([...local.found, ...remote.found])].sort()
        : clone(local.found.length >= remote.found.length ? local.found : remote.found);
    // Combining partial bubble selections can finish a stop. Leave the final
    // selection playable so completion and its reward go through the game reducer.
    if (result.found.length >= 3) result.found = result.found.slice(0, 2);
    return result;
}

function adventures(base: AdventureBook | undefined, local: AdventureBook | undefined, remote: AdventureBook | undefined): AdventureBook | undefined {
    if (!local && !remote) return undefined;
    const result: AdventureBook = { completions: {}, runs: {}, completion_ids: {} };
    for (const game of GAME_IDS) {
        const b = new Set(base?.completion_ids?.[game] ?? []);
        const l = new Set(local?.completion_ids?.[game] ?? []);
        const r = new Set(remote?.completion_ids?.[game] ?? []);
        const duplicate = [...l].filter(id => !b.has(id) && r.has(id)).length;
        result.completions[game] = Math.min(1000000, Math.max(0,
            count(base?.completions[game], local?.completions[game], remote?.completions[game]) - duplicate));
        result.completion_ids![game] = [...new Set([...b, ...l, ...r])].sort();
        const current = run(base?.runs[game], local?.runs[game], remote?.runs[game]);
        if (current) result.runs[game] = current;
    }
    return result;
}

/** Three-way merge. `base` is the last acknowledged common state, never a clock. */
export function mergeProgress(base: ProfileTransfer, local: ProfileTransfer, remote: ProfileTransfer): ProfileTransfer {
    const profile = clone(remote.profile);
    for (const key of Object.keys(local.profile) as (keyof typeof profile)[]) {
        if (['stats', 'adventures', 'learning', 'id'].includes(key)) continue;
        if (!equal(local.profile[key], base.profile[key])) (profile as any)[key] = clone(local.profile[key]);
    }
    if (local.profile.learning || remote.profile.learning) profile.learning = mergeLearning(local.profile.learning, remote.profile.learning);
    profile.id = local.profile.id;
    const b = sessions(base), l = sessions(local), r = sessions(remote);
    const merged = new Map<string, SessionStats>();
    for (const id of new Set([...b.keys(), ...l.keys(), ...r.keys()])) {
        const left = l.get(id), right = r.get(id), ancestor = b.get(id);
        merged.set(id, left && right ? session(ancestor, left, right) : clone(left ?? right ?? ancestor!));
    }
    const active = identity(local.profile.stats) !== identity(base.profile.stats) ? local.profile.stats : remote.profile.stats;
    profile.stats = clone(merged.get(identity(active))!);
    const book = adventures(base.profile.adventures, local.profile.adventures, remote.profile.adventures);
    if (book) profile.adventures = book;
    const history: ProfileTransfer['history'] = {};
    for (const item of [...merged.values()].sort((a, b) => a.start_time - b.start_time || identity(a).localeCompare(identity(b)))) {
        if (item.identifications || item.notes.identifications) (history[item.current_chord] ??= []).push(clone(item));
    }
    return { profile, history };
}
