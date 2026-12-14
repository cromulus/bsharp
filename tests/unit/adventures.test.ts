import { describe, expect, it } from 'vitest';
import { startAdventure, chooseAdventure, validateAdventures, earnedStickers } from '../../src/ts/adventures';

describe('listening adventures', () => {
    it('only pops matching bubbles, counts each bubble once, and awards once after five stops', () => {
        const book = { completions: {}, runs: {} };
        const run = startAdventure(book, 'bubbles', ['red', 'yellow'], 'piano_1', () => 0);
        const first = run.rounds[0];
        const wrong = first.options.findIndex(c => c !== first.targets[0]);
        expect(chooseAdventure(book, run, wrong)).toBe('miss');
        expect(run.step).toBe(0);
        const match = first.options.findIndex(c => c === first.targets[0]);
        expect(chooseAdventure(book, run, match)).toBe('match');
        expect(chooseAdventure(book, run, match)).toBe('ignored');
        while (run.step < 5) {
            const round = run.rounds[run.step];
            const index = round.options.findIndex((c, i) => c === round.targets[0] && !run.found.includes(i));
            chooseAdventure(book, run, index);
        }
        expect(book.completions).toEqual({ bubbles: 1 });
        expect(chooseAdventure(book, run, 0)).toBe('ignored');
        expect(earnedStickers(book).map(s => s.id)).toEqual(['bubbles-1']);
    });

    it('requires an ordered echo, with a fresh sequence after a mismatch', () => {
        const book = { completions: {}, runs: {} };
        const run = startAdventure(book, 'echo', ['red', 'yellow'], 'piano_1', () => 0);
        const round = run.rounds[0];
        expect(round.targets).toEqual(['red', 'yellow']);
        chooseAdventure(book, run, round.options.indexOf('red'));
        expect(run.found).toHaveLength(1);
        expect(chooseAdventure(book, run, round.options.indexOf('red'))).toBe('miss');
        expect(run.found).toHaveLength(0);
        chooseAdventure(book, run, round.options.indexOf('red'));
        expect(chooseAdventure(book, run, round.options.indexOf('yellow'))).toBe('advance');
        expect(run.step).toBe(1);
    });

    it('resumes a saved adventure, including popped bubbles, and preserves other games', () => {
        const book = { completions: {}, runs: {} };
        const run = startAdventure(book, 'bubbles', ['red', 'yellow'], 'piano_1', () => 0);
        chooseAdventure(book, run, run.rounds[0].options.indexOf('red'));
        startAdventure(book, 'trail', ['red', 'yellow'], 'piano_1');
        const restored = validateAdventures(JSON.parse(JSON.stringify(book)));
        const resumed = startAdventure(restored, 'bubbles', ['red', 'yellow'], 'piano_1');
        expect(resumed).toEqual(run);
        expect(restored.runs.trail).toBeDefined();
        expect(startAdventure(restored, 'bubbles', ['red'], 'guitar').instrument).toBe('guitar');
        expect(earnedStickers(restored)).toHaveLength(0);
    });

    it('rejects malformed imported progress without silently granting stickers', () => {
        expect(() => validateAdventures({ completions: { bubbles: -1 }, runs: {} })).toThrow();
        const book = { completions: {}, runs: {} };
        const run = startAdventure(book, 'trail', ['red'], 'piano_1');
        run.step = 9;
        expect(() => validateAdventures(book)).toThrow();
        expect(validateAdventures(undefined)).toEqual({ completions: {}, runs: {} });
    });
});
