import { CHORDS_TONE, INSTRUMENTS } from './data';

export const GAMES = {
    bubbles: { title: 'Bubble bay', icon: '◌', sticker: 'Bubble explorer', badge: '🫧', description: 'Pop only the bubbles that match the sound.', instruction: 'Find all 3 matching bubbles.', scene: 'The bay is full of musical bubbles.' },
    trail: { title: 'Pond hop', icon: '❧', sticker: 'Pond pal', badge: '🐸', description: 'Choose a sounding stone to cross the pond.', instruction: 'Pick the stone that matches the sound.', scene: 'Five little hops to the other side.' },
    cat: { title: 'Cat café', icon: '♧', sticker: 'Café helper', badge: '🐱', description: 'Serve the color our hungry cat asks for.', instruction: 'Which treat did the cat ask for?', scene: 'Five tasty treats for a new friend.' },
    echo: { title: 'Echo express', icon: '♫', sticker: 'Echo conductor', badge: '🚂', description: 'Hear two sounds. Tap their colors in order.', instruction: 'Listen to both, then tap the colors in order.', scene: 'Two sounds make a tiny musical train.' },
} as const;
export type GameId = keyof typeof GAMES;
export const GAME_IDS = Object.keys(GAMES) as GameId[];
export const ADVENTURE_LENGTH = 5;
export interface AdventureRound { targets: string[]; options: string[] }
export interface AdventureRun {
    id?: string;
    game: GameId;
    colors: string[];
    instrument: string;
    rounds: AdventureRound[];
    step: number;
    found: number[];
}
export interface AdventureBook {
    completion_ids?: Partial<Record<GameId, string[]>>;
    completions: Partial<Record<GameId, number>>;
    runs: Partial<Record<GameId, AdventureRun>>;
}

function shuffle<T>(items: T[], random: () => number): T[] {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

export function startAdventure(book: AdventureBook, game: GameId, colors: string[], instrument: string, random = Math.random): AdventureRun {
    if (!colors.length || colors.some(c => !Object.hasOwnProperty.call(CHORDS_TONE, c))) throw new Error('Choose some sounds first.');
    const old = book.runs[game];
    if (old && old.step < ADVENTURE_LENGTH && old.instrument === instrument && old.colors.join() === colors.join()) return old;
    const rounds = Array.from({ length: ADVENTURE_LENGTH }, () => {
        const target = colors[Math.floor(random() * colors.length)];
        const others = colors.filter(c => c !== target);
        const targets = game === 'echo' ? [target, others.length ? others[Math.floor(random() * others.length)] : target] : [target];
        const options = game === 'bubbles'
            ? shuffle([target, target, target, ...Array.from({ length: others.length ? 3 : 0 }, () => others[Math.floor(random() * others.length)])], random)
            : shuffle(colors, random);
        return { targets, options };
    });
    const run: AdventureRun = { id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, game, colors: [...colors], instrument, rounds, step: 0, found: [] };
    book.runs[game] = run;
    return run;
}

// Playback is deliberately outside this reducer: only a matching choice advances.
export function chooseAdventure(book: AdventureBook, run: AdventureRun, index: number): 'ignored' | 'miss' | 'match' | 'advance' | 'complete' {
    if (book.runs[run.game] !== run || run.step >= ADVENTURE_LENGTH || !Number.isInteger(index)) return 'ignored';
    const round = run.rounds[run.step];
    if (index < 0 || index >= round.options.length || (run.game === 'bubbles' && run.found.includes(index))) return 'ignored';
    const target = round.targets[run.game === 'echo' ? run.found.length : 0];
    if (round.options[index] !== target) {
        if (run.game === 'echo') run.found = [];
        return 'miss';
    }
    run.found.push(index);
    const needed = run.game === 'bubbles' ? 3 : run.game === 'echo' ? 2 : 1;
    if (run.found.length < needed) return 'match';
    run.step++;
    run.found = [];
    if (run.step === ADVENTURE_LENGTH) {
        if (run.id) {
            const ids = (book.completion_ids ??= {})[run.game] ??= [];
            if (ids.includes(run.id)) return 'complete';
            ids.push(run.id);
        }
        book.completions[run.game] = Math.min(1000000, (book.completions[run.game] ?? 0) + 1);
        return 'complete';
    }
    return 'advance';
}

export function earnedStickers(book: AdventureBook): { id: string; game: GameId; title: string; badge: string; threshold: number }[] {
    return GAME_IDS.flatMap(game => [1, 5, 10].filter(n => (book.completions[game] ?? 0) >= n).map(n => ({
        id: `${game}-${n}`, game, title: `${GAMES[game].sticker}${n === 5 ? ' · silver' : n === 10 ? ' · gold' : ''}`, badge: GAMES[game].badge, threshold: n,
    })));
}

// Validate optional progress at the backup/QR boundary. Old profiles need no migration.
export function validateAdventures(value: unknown): AdventureBook {
    if (value === undefined) return { completions: {}, runs: {} };
    const fail = (): never => { throw new Error('Invalid adventure progress.'); };
    const obj = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : fail();
    const data = obj(value), completions = obj(data.completions), runs = obj(data.runs);
    const result: AdventureBook = { completions: {}, runs: {} };
    if (data.completion_ids !== undefined) {
        const ids = obj(data.completion_ids);
        if (Object.keys(ids).some(k => !GAME_IDS.includes(k as GameId))) fail();
        result.completion_ids = {};
        for (const game of GAME_IDS) {
            if (ids[game] === undefined) continue;
            if (!Array.isArray(ids[game]) || ids[game].some((id: unknown) => typeof id !== 'string' || !/^[A-Za-z0-9_.-]{1,100}$/.test(id)) || new Set(ids[game]).size !== ids[game].length) fail();
            result.completion_ids[game] = [...ids[game]];
        }
    }
    if ([...Object.keys(completions), ...Object.keys(runs)].some(k => !GAME_IDS.includes(k as GameId))) fail();
    for (const game of GAME_IDS) {
        const count = completions[game];
        if (count !== undefined) {
            if (!Number.isSafeInteger(count) || count < 0 || count > 1000000) fail();
            result.completions[game] = count;
        }
        if (runs[game] === undefined) continue;
        const run = obj(runs[game]);
        if (run.game !== game || !INSTRUMENTS.some(i => i.id === run.instrument) || !Array.isArray(run.colors) || !run.colors.length || run.colors.length > 14 || new Set(run.colors).size !== run.colors.length || run.colors.some((c: unknown) => typeof c !== 'string' || !Object.hasOwnProperty.call(CHORDS_TONE, c))) fail();
        if (!Number.isInteger(run.step) || run.step < 0 || run.step > ADVENTURE_LENGTH || !Array.isArray(run.rounds) || run.rounds.length !== ADVENTURE_LENGTH || !Array.isArray(run.found)) fail();
        const rounds = run.rounds.map((value: unknown) => {
            const r = obj(value);
            if (!Array.isArray(r.targets) || r.targets.length !== (game === 'echo' ? 2 : 1) || r.targets.some((c: unknown) => !run.colors.includes(c)) || !Array.isArray(r.options) || r.options.some((c: unknown) => !run.colors.includes(c))) fail();
            if (game === 'bubbles' ? r.options.length !== (run.colors.length > 1 ? 6 : 3) || r.options.filter((c: string) => c === r.targets[0]).length !== 3 : r.options.length !== run.colors.length || new Set(r.options).size !== run.colors.length) fail();
            return { targets: [...r.targets], options: [...r.options] };
        });
        const needed = game === 'bubbles' ? 3 : game === 'echo' ? 2 : 1;
        if (run.found.length >= needed || (run.step === ADVENTURE_LENGTH && run.found.length)) fail();
        if (run.step < ADVENTURE_LENGTH) {
            const r = rounds[run.step];
            if (run.found.some((index: unknown, position: number) => !Number.isInteger(index) || Number(index) < 0 || Number(index) >= r.options.length || r.options[Number(index)] !== r.targets[game === 'echo' ? position : 0])) fail();
            if (game === 'bubbles' && new Set(run.found).size !== run.found.length) fail();
        }
        if (run.id !== undefined && (typeof run.id !== 'string' || !/^[A-Za-z0-9_.-]{1,100}$/.test(run.id))) fail();
        result.runs[game] = { ...(run.id ? { id: run.id } : {}), game, colors: [...run.colors], instrument: run.instrument, step: run.step, found: [...run.found], rounds };
    }
    return result;
}
