import { initJourney } from './journeyUi';
import { verifyAccess } from './access';
import { initAccessUi } from './accessUi';
import { initProfileTransfer } from './transferUi';
import { initSync, recoverSyncTransaction } from './sync';
import { initAdventures } from './adventureUi';
import { initBackupImport } from './backupUi';
import { initPwa } from './pwa';
import { loadState, getCurrentProfile, isRecent, STATE } from './state';
import {
    playAudio, selectFlagWrapper, nextAudio, resetStats, changeSelector,
    changeInstrumentSelector, playChord, getEmojiLock, stopCurrentAudio,
    toggleExplore, _CORRECT_COLOR
} from './game';
import { installParentGate } from './childUi';
import {
    toggleExpansionBar, toggleInfoboxVisibility, toggleStatsHistoryVisibility,
    toggleProfilePanel, applyColorScheme,
    toggleTrainerVisibility, closePanel, closeParentArea, initActiveState,
    populateProfileUiElements,
    updateStatsDisplay, setChordDisplayMode,
    openProfileAdder, closeProfileAdder, addProfile, submitProfileChanges,
    deleteProfile, enableDownload, triggerEasterEgg, downloadState,
    setCurrentProfile, resetCatEmoji, registerGameCallbacks,
    showScreenPinningInfo, closeScreenPinningModal,
} from './ui';
import { cleanSessionHistory } from './session_cleanup';
import { startNextArrowFill, resetNextArrowFill } from './nextArrowAnimation';

// Register callbacks to break circular dependency between ui.ts and game.ts
registerGameCallbacks(getEmojiLock, resetStats, changeSelector);

// Expose functions still used by inline handlers.
const w = window as unknown as Record<string, unknown>;
w.play_audio = playAudio;
w.next_audio = nextAudio;
w.reset_stats = resetStats;
w.change_selector = changeSelector;
w.change_instrument_selector = changeInstrumentSelector;
w.toggle_expansion_bar = toggleExpansionBar;
w.toggle_trainer_visibility = toggleTrainerVisibility;
w.toggle_infobox_visibility = toggleInfoboxVisibility;
w.close_panel = closeParentArea;
w.toggle_explore = toggleExplore;
w.toggle_stats_history_visibility = toggleStatsHistoryVisibility;
w.toggle_profile_panel = toggleProfilePanel;
w.open_profile_adder = openProfileAdder;
w.close_profile_adder = closeProfileAdder;
w.add_profile = addProfile;
w.submit_profile_changes = submitProfileChanges;
w.delete_profile = deleteProfile;
w.enable_download = enableDownload;
w.trigger_easter_egg = triggerEasterEgg;
w.download_state = downloadState;
w.play_chord = playChord;
w.show_screen_pinning_info = showScreenPinningInfo;
w.close_screen_pinning_modal = closeScreenPinningModal;
w.__bsharp_correct_color = () => _CORRECT_COLOR;
w.__bsharp_start_next_arrow_fill = startNextArrowFill;
w.__bsharp_reset_next_arrow_fill = resetNextArrowFill;

const FLAG_BOUNDARY_SLOP_PX = 10;

type PendingFlagPointer = {
    pointerId: number;
    wrapperElem: HTMLElement;
    leftOriginalBounds: boolean;
};

let pendingFlagPointer: PendingFlagPointer | null = null;

function flagWrapperFromEvent(event: PointerEvent, holder: HTMLElement): HTMLElement | null {
    const target = event.target as Element | null;
    const wrapperElem = target?.closest('.flag-wrapper.visible') as HTMLElement | null;
    if (!wrapperElem || !holder.contains(wrapperElem)) return null;
    return wrapperElem;
}

function isPointInsideElementBounds(
    x: number,
    y: number,
    elem: HTMLElement,
    slopPx = FLAG_BOUNDARY_SLOP_PX,
): boolean {
    const rect = elem.getBoundingClientRect();
    return (
        x >= rect.left - slopPx &&
        x <= rect.right + slopPx &&
        y >= rect.top - slopPx &&
        y <= rect.bottom + slopPx
    );
}

export function installFlagPointerHandling(): void {
    const holder = document.getElementById('flag-holder');
    if (!holder) return;

    holder.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (event.repeat) return;
            const pad = (event.target as Element).closest('.flag-wrapper.visible') as HTMLElement | null;
            if (pad) selectFlagWrapper(pad);
        }
    });

    holder.addEventListener('pointerdown', (event) => {
        if (pendingFlagPointer !== null) {
            pendingFlagPointer = null;
            return;
        }
        if (!event.isPrimary) return;
        const wrapperElem = flagWrapperFromEvent(event, holder);
        if (!wrapperElem) return;

        pendingFlagPointer = {
            pointerId: event.pointerId,
            wrapperElem,
            leftOriginalBounds: false,
        };

        if (wrapperElem.setPointerCapture) {
            wrapperElem.setPointerCapture(event.pointerId);
        }
    });

    holder.addEventListener('pointermove', (event) => {
        if (!pendingFlagPointer || pendingFlagPointer.pointerId !== event.pointerId) return;
        if (
            !isPointInsideElementBounds(
                event.clientX,
                event.clientY,
                pendingFlagPointer.wrapperElem,
            )
        ) {
            pendingFlagPointer.leftOriginalBounds = true;
        }
    });

    holder.addEventListener('pointerup', (event) => {
        if (!pendingFlagPointer || pendingFlagPointer.pointerId !== event.pointerId) return;

        const pending = pendingFlagPointer;
        pendingFlagPointer = null;

        if (
            !pending.leftOriginalBounds &&
            isPointInsideElementBounds(event.clientX, event.clientY, pending.wrapperElem)
        ) {
            event.preventDefault();
            selectFlagWrapper(pending.wrapperElem);
        }
    });

    const clearPointer = (event: PointerEvent) => {
        if (!pendingFlagPointer || pendingFlagPointer.pointerId !== event.pointerId) return;
        pendingFlagPointer = null;
    };

    holder.addEventListener('pointercancel', clearPointer);
    holder.addEventListener('lostpointercapture', clearPointer);
}

// Stop any playing audio when the user clicks an interactive element.
document.addEventListener('click', (e) => {
    const target = e.target as Element;
    if (target.closest('#play-button, #next-chord')) return;
    if (target.closest('[onclick], button, a, select, input')) {
        stopCurrentAudio();
    }
}, true);

document.addEventListener('DOMContentLoaded', async function () {
    if (!await verifyAccess()) return;
    try { recoverSyncTransaction(); }
    catch {
        document.getElementById('storage-status')!.textContent = 'Progress recovery needs available browser storage. Keep this page open and free some space before reloading.';
        return;
    }
    void initPwa();
    initBackupImport();
    loadState();

    const profile = getCurrentProfile();
    const stats = profile.stats;
    if (stats !== undefined && stats.updated_time !== undefined) {
        if (!isRecent(stats.updated_time)) {
            resetStats();
        }
    }

    populateProfileUiElements();
    setChordDisplayMode(profile.chord_display_mode);
    applyColorScheme(profile.color_scheme);
    changeInstrumentSelector(profile.current_instrument);
    changeSelector(profile.current_chord);
    installFlagPointerHandling();
    installParentGate(() => { stopCurrentAudio(); toggleExpansionBar(); }, closeParentArea);
    updateStatsDisplay();
    cleanSessionHistory();
    initActiveState();
    initProfileTransfer();
    initAdventures();
    initJourney();
    initAccessUi();
    initSync(() => {
        const current = getCurrentProfile();
        stopCurrentAudio();
        populateProfileUiElements();
        setChordDisplayMode(current.chord_display_mode);
        applyColorScheme(current.color_scheme);
        changeInstrumentSelector(current.current_instrument);
        changeSelector(current.current_chord);
        updateStatsDisplay();
    });
});

document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopCurrentAudio();
});
window.addEventListener('pagehide', stopCurrentAudio);
