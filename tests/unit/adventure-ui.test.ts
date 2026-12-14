// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initAdventures } from '../../src/ts/adventureUi';
import { getCurrentProfile, loadState, STATE } from '../../src/ts/state';
import { changeSelector, getEmojiLock, resetStats, stopCurrentAudio } from '../../src/ts/game';
import { registerGameCallbacks } from '../../src/ts/ui';
import { createTransferLink, parseTransferLink } from '../../src/ts/transfer';

const html = readFileSync('src/index.html', 'utf8');
const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click();
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };
const run = () => getCurrentProfile().adventures!.runs;
let sources: string[];

beforeEach(() => {
    document.body.innerHTML = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')).replace(/^<body[^>]*>/, '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
    localStorage.clear(); loadState(); sources = [];
    registerGameCallbacks(getEmojiLock, resetStats, changeSelector);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function () { sources.push(this.getAttribute('src')!); return Promise.resolve(); });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    changeSelector('yellow'); initAdventures(); click('#open-adventures');
});
afterEach(() => { stopCurrentAudio(); vi.restoreAllMocks(); });

it('plays each picked bubble, keeps misses intact, and resumes popped bubbles without scoring classic practice', async () => {
    click('.card-bubbles');
    const target = run().bubbles!.rounds[0].targets[0];
    click('.adventure-choice');
    expect(sources).toHaveLength(0);
    click('.adventure-listen'); await tick();
    expect(run().bubbles!.step).toBe(0);
    const wrong = document.querySelector<HTMLButtonElement>(`.adventure-choice:not([data-color="${target}"])`)!;
    wrong.click();
    expect(sources.at(-1)).toContain(`_${wrong.dataset.color}_`);
    expect(wrong.classList.contains('popped')).toBe(false);
    click(`.adventure-choice[data-color="${target}"]`);
    expect(document.querySelectorAll('.popped')).toHaveLength(1);
    click('#adventure-back'); click('.card-bubbles');
    expect(document.querySelectorAll('.popped')).toHaveLength(1);
    expect(getCurrentProfile().stats.identifications).toBe(0);
});

it('names a player, awards a sticker on five matches, persists it and includes it in transfers', async () => {
    (document.getElementById('adventure-name') as HTMLInputElement).value = 'Robin';
    document.getElementById('adventure-name-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(getCurrentProfile().name).toBe('Robin');
    click('.card-trail');
    for (let step = 0; step < 5; step++) {
        click('.adventure-listen'); await tick();
        const target = run().trail!.rounds[step].targets[0];
        click(`.adventure-choice[data-color="${target}"]`);
    }
    expect(document.getElementById('adventure-result')!.textContent).toContain('Pond pal');
    expect(getCurrentProfile().adventures!.completions.trail).toBe(1);
    const saved = JSON.parse(localStorage.getItem('bsharp_state')!);
    expect(saved.profiles[STATE.current_profile].adventures.completions.trail).toBe(1);
    const link = await createTransferLink({ profile: getCurrentProfile(), history: {} }, 'https://example.com/');
    expect((await parseTransferLink(link)).profile.adventures!.completions.trail).toBe(1);
    click('#adventure-back');
    const selector = document.getElementById('adventure-player-select') as HTMLSelectElement;
    selector.value = '100'; selector.dispatchEvent(new Event('change'));
    expect(document.querySelectorAll('.album-sticker.collected')).toHaveLength(0);
});

it('keeps choices unavailable after failed or cancelled playback, and lets replay retry', async () => {
    click('.card-echo');
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new DOMException('Blocked', 'NotAllowedError'));
    click('.adventure-listen'); await tick();
    expect(document.getElementById('adventure-feedback')!.textContent).toContain('could not play');
    expect(document.querySelector<HTMLButtonElement>('.adventure-choice')!.disabled).toBe(true);
    click('.adventure-listen'); await tick();
    expect(document.querySelector<HTMLButtonElement>('.adventure-choice')!.disabled).toBe(true);
    click('.adventure-listen:nth-child(2)'); await tick();
    expect(document.querySelector<HTMLButtonElement>('.adventure-choice')!.disabled).toBe(false);
    expect(run().echo!.step).toBe(0);
    let done!: () => void;
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementationOnce(() => new Promise<void>(resolve => { done = resolve; }));
    click('.adventure-listen'); click('#adventure-back'); click('.card-cat');
    done(); await tick();
    expect(document.querySelector<HTMLButtonElement>('.adventure-choice')!.disabled).toBe(true);
    expect(run().cat!.step).toBe(0);
});
