import { getCurrentProfile, getCurrentTargetNumber } from './state';

export type ChildStage = 'ready' | 'loading' | 'choose' | 'correction' | 'feedback' | 'complete' | 'explore';
let stage: ChildStage = 'ready';
export function getChildStage(): ChildStage { return stage; }

const messages: Record<ChildStage, string> = {
    ready: 'Tap to listen', loading: 'Listen…', choose: 'Which color?',
    correction: 'Let’s compare!', feedback: 'Nice listening!',
    complete: 'All done for now', explore: 'Try the sounds',
};

export function setChildStage(next: ChildStage): void {
    stage = next;
    document.body.dataset.stage = next;
    document.body.classList.toggle('gentle-hints', getCurrentProfile().enable_onboarding_hints);
    const label = document.getElementById('child-prompt');
    if (label) label.textContent = messages[next];
    const hint = document.getElementById('child-hint');
    const hints: Record<ChildStage, string> = {
        ready: 'Press the speaker to start.', loading: 'Get your listening ears ready.',
        choose: 'Tap your pick — it will play its sound.',
        correction: 'Tap any color to compare, or go to the next sound.',
        feedback: 'Tap any color to compare, or go to the next sound.',
        complete: 'You filled your listening trail!', explore: 'Every color has a sound. Try them all!',
    };
    if (hint) hint.textContent = hints[next];
    const play = document.getElementById('play-button') as HTMLButtonElement;
    const advance = document.getElementById('next-chord') as HTMLButtonElement;
    if (play) {
        play.disabled = next === 'complete' || next === 'explore';
        const answered = next === 'correction' || next === 'feedback';
        play.setAttribute('aria-label', answered ? 'Replay the mystery sound' : 'Listen to the sound again');
        const caption = play.querySelector('.control-label');
        if (caption) caption.textContent = answered ? 'Mystery sound' : 'Listen';
    }
    if (advance) {
        advance.disabled = next !== 'feedback' && next !== 'correction';
        advance.classList.toggle('deactivated', advance.disabled);
        const last = getCurrentProfile().stats.identifications >= getCurrentTargetNumber();
        advance.setAttribute('aria-label', last ? 'Finish practice' : 'Next sound');
        advance.classList.toggle('last-sound', last);
        const caption = advance.querySelector('.control-label');
        if (caption) caption.textContent = last ? 'Finish' : 'Next';
    }
    const explore = document.getElementById('explore-button');
    if (explore) {
        explore.setAttribute('aria-pressed', String(next === 'explore'));
        explore.setAttribute('aria-label', next === 'explore' ? 'Return to practice' : 'Explore sounds without scoring');
        explore.querySelector('i')!.className = next === 'explore' ? 'fa fa-play' : 'fa fa-music';
        explore.querySelector('span')!.textContent = next === 'explore' ? 'Play a round' : 'Try the sounds';
    }
    document.querySelectorAll<HTMLElement>('#flag-holder .flag-wrapper').forEach(pad => {
        const answered = next === 'correction' || next === 'feedback';
        const enabled = next === 'choose' || next === 'explore' || answered;
        const selected = pad.classList.contains('answer-selected');
        pad.setAttribute('aria-pressed', String(selected));
        const color = pad.dataset.color!.replace('light', 'light ').replace('skyblue', 'sky blue');
        pad.setAttribute('aria-label', `${color} sound${selected ? ', your pick' : ''}${answered && pad.querySelector('.flag-correct') ? ', matches the mystery sound' : ''}${answered ? '. Tap to hear again' : ''}`);
        pad.setAttribute('aria-disabled', String(!enabled));
        pad.tabIndex = enabled && pad.classList.contains('visible') ? 0 : -1;
    });
    const activeStep = next === 'ready' || next === 'loading' ? 'listen' : next === 'complete' ? 'next' : next === 'feedback' || next === 'correction' || next === 'explore' ? 'compare' : 'choose';
    document.querySelectorAll<HTMLElement>('[data-game-step]').forEach(step => {
        step.classList.toggle('current', step.dataset.gameStep === activeStep);
        if (step.dataset.gameStep === activeStep) step.setAttribute('aria-current', 'step');
        else step.removeAttribute('aria-current');
    });
    updateChildProgress();
}

export function updateChildProgress(): void {
    const progress = document.getElementById('practice-progress');
    if (!progress) return;
    const total = getCurrentTargetNumber();
    const done = Math.min(getCurrentProfile().stats.identifications, total);
    progress.setAttribute('aria-valuemax', String(total));
    progress.setAttribute('aria-valuenow', String(done));
    progress.setAttribute('aria-valuetext', `${done} of ${total} sounds practiced`);
    const count = document.getElementById('practice-count');
    if (count) count.textContent = `${done} / ${total} sounds`;
    // Five stepping stones describe progress, not accuracy. Never penalize mistakes.
    progress.replaceChildren(...Array.from({ length: 5 }, (_, i) => {
        const stone = document.createElement('span');
        stone.className = 'progress-stone';
        stone.classList.toggle('filled', done / total * 5 >= i + 1);
        stone.style.setProperty('--fill', `${Math.max(0, Math.min(1, done / total * 5 - i)) * 100}%`);
        stone.setAttribute('aria-hidden', 'true');
        return stone;
    }));
}

export function installParentGate(open: () => void, close: () => void): void {
    const button = document.getElementById('hamburger-link') as HTMLButtonElement;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let suppressClick = false;
    let keyboardHolding = false;
    const cancel = () => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        keyboardHolding = false;
        button.classList.remove('holding');
    };
    const start = (fromKeyboard = false) => {
        if (document.body.classList.contains('parent-mode') || timer !== null) return;
        keyboardHolding = fromKeyboard;
        button.classList.add('holding');
        timer = setTimeout(() => {
            cancel();
            suppressClick = true;
            open();
        }, 1200);
    };
    button.addEventListener('pointerdown', e => { if (e.isPrimary && e.button === 0) start(); });
    button.addEventListener('pointerup', cancel);
    button.addEventListener('pointerleave', () => { if (!keyboardHolding) cancel(); });
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('keydown', e => {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) start(true); }
    });
    button.addEventListener('keyup', e => {
        if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault(); cancel();
            if (suppressClick) suppressClick = false;
            else if (document.body.classList.contains('parent-mode')) close();
        }
    });
    button.addEventListener('click', () => {
        if (suppressClick) { suppressClick = false; return; }
        if (document.body.classList.contains('parent-mode')) close();
        else document.getElementById('parent-hint')!.textContent = 'Hold the lock for a moment to open parent controls.';
    });
    button.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { cancel(); close(); } });
}
