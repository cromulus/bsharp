// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { loadState, getCurrentProfile, getSessionHistory } from '../../src/ts/state';
import { playAudio, selectFlagWrapper, nextAudio, changeSelector, stopCurrentAudio, toggleExplore } from '../../src/ts/game';

const html = readFileSync('src/index.html', 'utf8');
const pad = (color: string) => document.getElementById(`${color}-flag`)!;
let played: string[];
let player: HTMLMediaElement;

beforeEach(() => {
    document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
    document.body.className = '';
    localStorage.clear();
    loadState();
    const history = getSessionHistory();
    for (const key of Object.keys(history)) delete history[key];
    (window as any).__bsharp_test_deterministic_color = 'red';
    played = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function () {
        player = this;
        played.push(this.getAttribute('src')!);
        return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    changeSelector('yellow');
});
afterEach(() => { stopCurrentAudio(); vi.restoreAllMocks(); });

it('plays the chosen sound immediately and keeps the original pick marked throughout comparison', async () => {
    await playAudio();
    const mystery = played[0];
    selectFlagWrapper(pad('yellow'));
    expect(played.at(-1)).toContain('_yellow_');
    expect(pad('yellow').classList.contains('answer-selected')).toBe(true);
    expect(pad('yellow').getAttribute('aria-pressed')).toBe('true');
    expect(pad('red').getAttribute('aria-disabled')).toBe('false');
    expect(pad('yellow').getAttribute('aria-disabled')).toBe('false');
    expect(document.body.dataset.stage).toBe('correction');
    expect(document.getElementById('next-chord')!.hasAttribute('disabled')).toBe(false);
    await Promise.resolve();
    expect(pad('yellow').classList.contains('preview-playing')).toBe(true);
    selectFlagWrapper(pad('red'));
    expect(played.at(-1)).toBe(mystery);
    await Promise.resolve();
    expect(document.body.dataset.stage).toBe('correction');
    selectFlagWrapper(pad('yellow'));
    await Promise.resolve();
    expect(pad('yellow').classList.contains('answer-selected')).toBe(true);
    expect(pad('red').classList.contains('answer-selected')).toBe(false);
    expect(getCurrentProfile().stats).toMatchObject({ correct: 0, identifications: 1, confusion_matrix: { red: { yellow: 1 } } });
    expect(document.getElementById('next-chord')!.hasAttribute('disabled')).toBe(false);
});

it('allows comparison after a correct answer, clears playing feedback on end, and clears the pick on Next', async () => {
    await playAudio();
    selectFlagWrapper(pad('red'));
    expect(played).toHaveLength(2);
    await Promise.resolve();
    expect(pad('red').classList.contains('preview-playing')).toBe(true);
    player.dispatchEvent(new Event('ended'));
    expect(pad('red').classList.contains('preview-playing')).toBe(false);
    selectFlagWrapper(pad('yellow'));
    expect(played.at(-1)).toContain('_yellow_');
    await Promise.resolve();
    expect(getCurrentProfile().stats).toMatchObject({ correct: 1, identifications: 1 });
    nextAudio();
    expect(document.querySelector('.answer-selected')).toBeNull();
    expect(document.querySelector('.preview-playing')).toBeNull();
    expect(pad('red').getAttribute('aria-pressed')).toBe('false');
    await Promise.resolve();
    expect(document.body.dataset.stage).toBe('choose');
});

it('keeps the recorded answer when its audio fails, and retries without counting a second answer', async () => {
    await playAudio();
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new DOMException('Unavailable', 'NotAllowedError'));
    selectFlagWrapper(pad('yellow'));
    await Promise.resolve(); await Promise.resolve();
    expect(document.querySelector('.preview-playing')).toBeNull();
    expect(document.getElementById('audio-status')!.textContent).toMatch(/retry/);
    expect(pad('yellow').classList.contains('answer-selected')).toBe(true);
    selectFlagWrapper(pad('yellow'));
    await Promise.resolve();
    expect(pad('yellow').classList.contains('preview-playing')).toBe(true);
    expect(getCurrentProfile().stats.identifications).toBe(1);
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new DOMException('Unavailable', 'NotAllowedError'));
    selectFlagWrapper(pad('red'));
    await Promise.resolve(); await Promise.resolve();
    expect(document.body.dataset.stage).toBe('correction');
    selectFlagWrapper(pad('red'));
    await Promise.resolve();
    expect(document.body.dataset.stage).toBe('correction');
});

it('ignores stale playback success after another tap or Next', async () => {
    await playAudio();
    let resolve!: () => void;
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
    selectFlagWrapper(pad('yellow'));
    selectFlagWrapper(pad('red'));
    await Promise.resolve();
    resolve(); await Promise.resolve();
    expect(pad('red').classList.contains('preview-playing')).toBe(true);
    expect(pad('yellow').classList.contains('preview-playing')).toBe(false);
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
    selectFlagWrapper(pad('yellow'));
    nextAudio();
    resolve(); await Promise.resolve();
    expect(document.querySelector('.preview-playing')).toBeNull();
    expect(document.body.dataset.stage).toBe('choose');
});

it('keeps previews unscored, requires a first listen, and allows comparison on the final answer', async () => {
    selectFlagWrapper(pad('yellow'));
    expect(played).toHaveLength(0);
    toggleExplore();
    selectFlagWrapper(pad('yellow'));
    await Promise.resolve();
    expect(played.at(-1)).toContain('_yellow_');
    expect(getCurrentProfile().stats.identifications).toBe(0);
    toggleExplore();
    getCurrentProfile().target_number = 1;
    await playAudio();
    selectFlagWrapper(pad('red'));
    selectFlagWrapper(pad('yellow'));
    await Promise.resolve();
    expect(played.at(-1)).toContain('_yellow_');
    expect(document.getElementById('next-chord')!.getAttribute('aria-label')).toBe('Finish practice');
    nextAudio();
    const count = played.length;
    selectFlagWrapper(pad('red'));
    expect(played).toHaveLength(count);
    expect(document.body.dataset.stage).toBe('complete');
});


it('makes Next available on a wrong answer even if the chosen audio never starts', async () => {
    await playAudio();
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementationOnce(() => new Promise<void>(() => {}));
    selectFlagWrapper(pad('yellow'));
    expect(document.getElementById('next-chord')!.hasAttribute('disabled')).toBe(false);
    nextAudio();
    await Promise.resolve();
    expect(document.body.dataset.stage).toBe('choose');
    expect(getCurrentProfile().stats).toMatchObject({ correct: 0, identifications: 1 });
});
