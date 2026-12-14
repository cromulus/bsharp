import { emptyLearning,recordPractice } from './learning';
import { ADVENTURE_LENGTH, AdventureBook, AdventureRun, chooseAdventure, earnedStickers, GAME_IDS, GameId, GAMES, startAdventure, validateAdventures } from './adventures';
import { getCurrentProfile, newProfile, saveState, STATE } from './state';
import { getSelectedColors, stopCurrentAudio } from './game';
import { setCurrentProfile } from './ui';
import { audioFileElem, getAudioFiles, playMedia } from './audio';
import { INSTRUMENTS } from './data';

const COLORS: Record<string, string> = { red: '#f44336', yellow: '#ffe34b', blue: '#3278e8', black: '#252936', green: '#35ad67', orange: '#ff933b', purple: '#9859ce', pink: '#f68fb8', brown: '#9d6243', gray: '#929ca7', tan: '#d6b788', lightgreen: '#b4e495', lightpurple: '#d4b7f3', skyblue: '#8ddcf4' };
const COLOR_NAMES: Record<string, string> = { lightgreen: 'light green', lightpurple: 'light purple', skyblue: 'sky blue' };
const CAT = '<svg viewBox="0 0 180 160" aria-hidden="true"><path d="M30 70 20 12 68 42M112 42 160 12 150 70" fill="#eab777" stroke="#795c48" stroke-width="6" stroke-linejoin="round"/><ellipse cx="90" cy="92" rx="70" ry="60" fill="#f2c58e" stroke="#795c48" stroke-width="6"/><path d="m56 88 7 6 7-6m40 0 7 6 7-6M80 110q10 16 20 0M87 105h6" fill="none" stroke="#594a40" stroke-width="6" stroke-linecap="round"/><path d="m22 103 23 5m-23 6 23 2m90-8 23-5m-23 13 23-2" stroke="#795c48" stroke-width="4"/><ellipse cx="48" cy="105" rx="10" ry="5" fill="#df9d87"/><ellipse cx="132" cy="105" rx="10" ry="5" fill="#df9d87"/></svg>';

export function initAdventures(): void {
    const dialog = document.getElementById('adventure-dialog') as HTMLDialogElement;
    if (!dialog) return;
    const hub = document.getElementById('adventure-hub')!;
    const play = document.getElementById('adventure-play')!;
    const result = document.getElementById('adventure-result')!;
    const board = document.getElementById('adventure-board')!;
    const feedback = document.getElementById('adventure-feedback')!;
    const soundControls = document.getElementById('adventure-sounds')!;
    const playerSelect = document.getElementById('adventure-player-select') as HTMLSelectElement;
    const nameInput = document.getElementById('adventure-name') as HTMLInputElement;
    let run: AdventureRun | null = null;
    let heard = new Set<number>();
    let returnFocus: HTMLElement | null = null;

    function book(): AdventureBook {
        const profile = getCurrentProfile();
        if (!profile.adventures) profile.adventures = { completions: {}, runs: {} };
        return profile.adventures;
    }

    function showHub(): void {
        stopCurrentAudio();
        run = null;
        hub.hidden = false;
        play.hidden = result.hidden = true;
        document.getElementById('adventure-back')!.hidden = true;
        document.getElementById('adventure-player')!.textContent = `${getCurrentProfile().name}’s adventures`;
        document.getElementById('adventure-sound-set')!.textContent = `${INSTRUMENTS.find(i => i.id === getCurrentProfile().current_instrument)?.display ?? 'Piano'} · ${getSelectedColors().length} ${getSelectedColors().length === 1 ? 'color' : 'colors'} from this player’s practice setup`;
        playerSelect.replaceChildren(...Object.values(STATE.profiles).map(p => {
            const option = document.createElement('option');
            option.value = String(p.id); option.textContent = p.name;
            return option;
        }));
        playerSelect.value = String(getCurrentProfile().id);
        document.getElementById('adventure-name-form')!.hidden = Object.keys(STATE.profiles).length > 1;
        document.getElementById('adventure-name-error')!.textContent = '';
        const gameList = document.getElementById('adventure-games')!;
        gameList.replaceChildren(...GAME_IDS.map(game => {
            const info = GAMES[game], saved = book().runs[game];
            const resumable = saved && saved.step < ADVENTURE_LENGTH && saved.instrument === getCurrentProfile().current_instrument && saved.colors.join() === getSelectedColors().join();
            const button = document.createElement('button');
            button.className = `adventure-card card-${game}`;
            button.type = 'button';
            button.innerHTML = `<span class="game-postcard" aria-hidden="true"><span>${info.badge}</span><i></i><i></i></span><span class="game-card-copy"><strong>${info.title}</strong><span>${info.description}</span><b>${resumable ? `Continue · ${saved.step} / 5` : '5 stops · Let’s play'} <span aria-hidden="true">→</span></b></span>`;
            button.addEventListener('click', () => begin(game));
            return button;
        }));
        renderAlbum();
    }

    function renderAlbum(): void {
        const earned = earnedStickers(book());
        document.getElementById('sticker-count')!.textContent = `${earned.length} / 12 collected`;
        const album = document.getElementById('adventure-album')!;
        album.replaceChildren(...GAME_IDS.flatMap(game => [1, 5, 10].map(threshold => {
            const sticker = earned.find(s => s.id === `${game}-${threshold}`);
            const card = document.createElement('div');
            card.className = `album-sticker ${sticker ? 'collected' : 'uncollected'} tier-${threshold}`;
            card.setAttribute('role', 'img');
            card.setAttribute('aria-label', sticker ? `${sticker.title} sticker, collected` : `${GAMES[game].sticker}${threshold === 5 ? ' silver' : threshold === 10 ? ' gold' : ''}, complete ${threshold} ${GAMES[game].title} adventures to collect`);
            card.innerHTML = `<span aria-hidden="true">${sticker ? sticker.badge : '✧'}</span><strong></strong><small></small>`;
            card.querySelector('strong')!.textContent = sticker ? sticker.title : GAMES[game].sticker;
            card.querySelector('small')!.textContent = sticker ? 'Collected!' : `${Math.min(book().completions[game] ?? 0, threshold)} / ${threshold} adventures`;
            return card;
        })));
    }

    function begin(game: GameId): void {
        stopCurrentAudio();
        run = startAdventure(book(), game, getSelectedColors(), getCurrentProfile().current_instrument);
        saveState();
        hub.hidden = result.hidden = true;
        play.hidden = false;
        document.getElementById('adventure-back')!.hidden = false;
        play.dataset.game = game;
        document.getElementById('adventure-game-title')!.textContent = GAMES[game].title;
        document.getElementById('adventure-instruction')!.textContent = GAMES[game].instruction;
        renderRound();
        soundControls.querySelector('button')?.focus();
    }

    function renderRound(): void {
        if (!run) return;
        heard = new Set();
        feedback.textContent = 'Press Listen when you’re ready.';
        const progress = document.getElementById('adventure-progress')!;
        progress.setAttribute('aria-valuenow', String(run.step));
        progress.setAttribute('aria-valuetext', `${run.step} of 5 stops completed`);
        progress.replaceChildren(...Array.from({ length: 5 }, (_, i) => {
            const dot = document.createElement('span');
            dot.textContent = i < run!.step ? '✓' : String(i + 1);
            dot.className = i < run!.step ? 'done' : i === run!.step ? 'current' : '';
            dot.setAttribute('aria-hidden', 'true');
            return dot;
        }));
        document.getElementById('adventure-stop')!.textContent = `Stop ${run.step + 1} of 5`;
        const scene = document.getElementById('adventure-scene')!;
        scene.innerHTML = run.game === 'cat' ? `<div class="cafe-cat">${CAT}</div><div class="treat-plate">${'● '.repeat(run.step)}<span>Five treats, one happy cat</span></div>`
            : run.game === 'trail' ? `<div class="pond-journey"><span style="--hop:${run.step}">🐸</span>${'<i></i>'.repeat(5)}<b>⚑</b></div>`
            : run.game === 'echo' ? '<div class="echo-train" aria-hidden="true"><span>🚂</span><i>1</i><i>2</i></div>'
            : '<div class="bubble-scene" aria-hidden="true"><i></i><i></i><i></i><span>Pop, pop, pop!</span></div>';
        soundControls.replaceChildren(...run.rounds[run.step].targets.map((_, index) => {
            const button = document.createElement('button');
            button.type = 'button'; button.className = 'adventure-listen';
            button.innerHTML = `<i class="fa fa-volume-up" aria-hidden="true"></i><span>${run!.game === 'echo' ? `${index + 1} · Listen` : 'Listen'}</span>`;
            button.setAttribute('aria-label', run!.game === 'echo' ? `Listen to sound ${index + 1}` : 'Listen to the mystery sound');
            button.addEventListener('click', () => listen(index, button));
            return button;
        }));
        board.replaceChildren(...run.rounds[run.step].options.map((color, index) => {
            const button = document.createElement('button');
            const name = COLOR_NAMES[color] ?? color;
            button.className = 'adventure-choice'; button.type = 'button';
            button.dataset.color = color;
            button.style.setProperty('--choice-color', COLORS[color]);
            button.setAttribute('aria-label', `${name} ${run!.game === 'bubbles' ? 'bubble' : run!.game === 'trail' ? 'stone' : run!.game === 'cat' ? 'treat' : 'sound'}`);
            button.innerHTML = `<span class="choice-shape" aria-hidden="true">${run!.game === 'cat' ? '♥' : run!.game === 'echo' ? '♪' : ''}</span><span class="choice-name">${name}</span><span class="choice-mark" aria-hidden="true">✓</span>`;
            button.addEventListener('click', () => choose(index, button));
            return button;
        }));
        updateChoices();
    }

    function sound(color: string, onStarted = () => {}): void {
        if (!run) return;
        stopCurrentAudio();
        soundControls.querySelectorAll('.playing').forEach(b => b.classList.remove('playing'));
        const recording = getAudioFiles(run.instrument).get(color)?.[0];
        if (!recording) { feedback.textContent = 'This sound is unavailable. Try another instrument in Grown-ups.'; return; }
        playMedia(audioFileElem(recording, () => {
            soundControls.querySelectorAll('.playing').forEach(b => b.classList.remove('playing'));
        }), onStarted, () => { feedback.textContent = 'Sound could not play. Press Listen to try again.'; });
    }

    function listen(index: number, button: HTMLButtonElement): void {
        if (!run) return;
        const active = run, step = run.step;
        soundControls.querySelectorAll('.playing').forEach(b => b.classList.remove('playing'));
        sound(run.rounds[run.step].targets[index], () => {
            if (run !== active || run.step !== step || !dialog.open) return;
            heard.add(index);
            button.classList.add('playing');
            updateChoices();
            feedback.textContent = heard.size < run.rounds[run.step].targets.length ? 'Now listen to the other sound.' : GAMES[run.game].instruction;
        });
    }

    function updateChoices(): void {
        if (!run) return;
        const ready = heard.size === run.rounds[run.step].targets.length;
        board.querySelectorAll<HTMLButtonElement>('button').forEach((button, index) => {
            const popped = run!.game === 'bubbles' && run!.found.includes(index);
            button.classList.toggle('popped', popped);
            button.disabled = !ready || popped;
        });
        if (run.game === 'echo') document.querySelectorAll('#adventure-scene .echo-train i').forEach((car, i) => {
            car.textContent = i < run!.found.length ? '✓' : String(i + 1);
            car.classList.toggle('loaded', i < run!.found.length);
        });
    }

    function choose(index: number, button: HTMLButtonElement): void {
        if (!run || button.disabled) return;
        const color = run.rounds[run.step].options[index];
        const before = earnedStickers(book()).length;
        const profile=getCurrentProfile();
        run.id??=crypto.randomUUID();
        const position=run.game==='echo'?run.found.length:0;
        const target=run.rounds[run.step].targets[position];
        recordPractice(profile.learning??=emptyLearning(),run.instrument,target,color,`${run.id}:${run.step}:${position}`,run.colors.length>1&&run.game!=='echo');
        const outcome = chooseAdventure(book(), run, index);
        if (outcome === 'ignored') return;
        sound(color);
        saveState();
        board.querySelectorAll('.picked, .try-again').forEach(b => b.classList.remove('picked', 'try-again'));
        button.classList.add(outcome === 'miss' ? 'try-again' : 'picked');
        if (outcome === 'complete') {
            showResult(earnedStickers(book()).length > before);
        } else if (outcome === 'advance') {
            renderRound();
            feedback.textContent = 'You found it! Listen for the next stop.';
            soundControls.querySelector('button')?.focus();
        } else {
            updateChoices();
            feedback.textContent = outcome === 'miss' ? (run.game === 'echo' ? 'Let’s try that order again. Start with sound 1.' : 'That’s a different sound. Listen again, then try another color.') : run.game === 'bubbles' ? `${run.found.length} of 3 bubbles popped. Find the rest!` : 'First sound aboard! Now pick the second.';
        }
    }

    function showResult(newSticker: boolean): void {
        const game = run!.game, info = GAMES[game];
        play.hidden = true; result.hidden = false;
        const earned = earnedStickers(book()).filter(s => s.game === game);
        const latest = earned[earned.length - 1];
        result.replaceChildren();
        const art = document.createElement('div'); art.className = 'reward-sticker'; art.textContent = info.badge; art.setAttribute('aria-hidden', 'true');
        const title = document.createElement('h2'); title.tabIndex = -1; title.textContent = `You did it, ${getCurrentProfile().name}!`;
        const subtitle = document.createElement('p'); subtitle.textContent = newSticker ? `${latest.title} is in your sticker book!` : `Another ${info.title} adventure completed!`;
        const next = [5, 10].find(n => n > (book().completions[game] ?? 0));
        const detail = document.createElement('p'); detail.className = 'reward-detail'; detail.textContent = next ? `${book().completions[game]} adventures finished. A ${next === 5 ? 'silver' : 'gold'} sticker awaits at ${next}.` : 'Your whole set is collected. Play again whenever you like.';
        const album = document.createElement('button'); album.type = 'button'; album.className = 'adventure-primary'; album.textContent = 'Open my sticker book'; album.onclick = () => { showHub(); document.getElementById('sticker-heading')!.focus(); };
        const again = document.createElement('button'); again.type = 'button'; again.className = 'adventure-quiet'; again.textContent = 'Play this adventure again'; again.onclick = () => begin(game);
        result.append(art, title, subtitle, detail, album, again);
        title.focus();
    }

    document.getElementById('open-adventures')!.addEventListener('click', () => {
        returnFocus = document.activeElement as HTMLElement;
        try { getCurrentProfile().adventures = validateAdventures(getCurrentProfile().adventures); }
        catch { document.getElementById('storage-status')!.textContent = 'Adventure progress could not be read. Export this profile before restoring a backup.'; return; }
        showHub(); dialog.showModal();
    });
    document.getElementById('close-adventures')!.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { stopCurrentAudio(); run = null; returnFocus?.focus(); });
    document.getElementById('adventure-back')!.addEventListener('click', () => { showHub(); document.getElementById('adventure-player')!.focus(); });
    playerSelect.addEventListener('change', () => {
        stopCurrentAudio(); setCurrentProfile(STATE.profiles[Number(playerSelect.value)]); showHub();
    });
    document.getElementById('adventure-add-player')!.addEventListener('click', () => {
        document.getElementById('adventure-name-form')!.hidden = false;
        nameInput.focus();
    });
    document.getElementById('adventure-name-form')!.addEventListener('submit', e => {
        e.preventDefault();
        const name = nameInput.value.trim();
        const error = document.getElementById('adventure-name-error')!;
        if (!name || name.length > 40) { error.textContent = 'Pick a name with 1–40 letters or characters.'; nameInput.focus(); return; }
        if (Object.values(STATE.profiles).some(p => p.name.toLowerCase() === name.toLowerCase())) { error.textContent = 'That player is already here. Choose them above, or use a different name.'; return; }
        const profile = newProfile(name, 'fa-star');
        STATE.profiles[profile.id] = profile;
        setCurrentProfile(profile); saveState(); nameInput.value = '';
        showHub(); document.getElementById('adventure-player')!.focus();
    });
}
