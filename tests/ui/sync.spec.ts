import { test, expect } from '@playwright/test';
import { createProfile, openProfilePanel } from './helpers';

test('QR paired browsers keep names, progress and stickers in sync after offline play', async ({ browser }) => {
    test.skip(!process.env.BSHARP_SYNC_TEST, 'Requires the sync test server');
    const a = await browser.newContext(), b = await browser.newContext();
    const left = await a.newPage(), right = await b.newPage();
    try {
        await left.goto('/');
        await createProfile(left, 'Explorer');
        await openProfilePanel(left);
        await left.locator('#open-transfer').click();
        await left.locator('#generate-transfer').click();
        await expect(left.locator('#transfer-link')).toHaveValue(/#bsharp-sync=1\./);
        const url = await left.locator('#transfer-link').inputValue();
        await right.goto(url);
        await expect(right.locator('#transfer-preview')).toContainText('stay in sync');
        await right.locator('#apply-transfer').click();
        await expect(right.locator('#profile-sync-status')).toContainText('Synced');
        await left.locator('#close-transfer').click();
        await left.evaluate(() => {
            const state = JSON.parse(localStorage.getItem('bsharp_state')!);
            state.profiles[state.current_profile].name = 'Space Explorer';
            localStorage.setItem('bsharp_state', JSON.stringify(state));
        });
        await left.reload();
        await expect.poll(() => right.evaluate(() => {
            const s = JSON.parse(localStorage.getItem('bsharp_state')!); return s.profiles[s.current_profile].name;
        })).toBe('Space Explorer');
        await b.setOffline(true);
        await right.evaluate(() => {
            const state = JSON.parse(localStorage.getItem('bsharp_state')!);
            state.profiles[state.current_profile].adventures = { completions: { cat: 1 }, runs: {}, completion_ids: { cat: ['offline-cat'] } };
            localStorage.setItem('bsharp_state', JSON.stringify(state));
        });
        // Preserve offline edits across a closed browser page, then reconnect.
        await right.close();
        await b.setOffline(false);
        const resumed = await b.newPage();
        await resumed.goto('/');
        await expect.poll(() => left.evaluate(() => {
            const s = JSON.parse(localStorage.getItem('bsharp_state')!); return s.profiles[s.current_profile].adventures?.completions.cat ?? 0;
        })).toBe(1);
        await resumed.reload();
        await expect.poll(() => resumed.evaluate(() => {
            const s = JSON.parse(localStorage.getItem('bsharp_state')!); return s.profiles[s.current_profile].adventures?.completions.cat ?? 0;
        })).toBe(1);
    } finally { await a.close(); await b.close(); }
});

test('simultaneous offline answers merge once across browser restarts', async ({ browser }) => {
    test.skip(!process.env.BSHARP_SYNC_TEST, 'Requires the sync test server');
    const a = await browser.newContext(), b = await browser.newContext();
    let left = await a.newPage(), right = await b.newPage();
    const total = async (page: typeof left) => page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem('bsharp_state')!);
        return s.profiles[s.current_profile].stats.identifications;
    });
    try {
        await left.goto('/');
        await createProfile(left, 'Together');
        await openProfilePanel(left);
        await left.locator('#open-transfer').click();
        await left.locator('#generate-transfer').click();
        await expect(left.locator('#transfer-link')).toHaveValue(/#bsharp-sync=1\./);
        await right.goto(await left.locator('#transfer-link').inputValue());
        await right.locator('#apply-transfer').click();
        await left.locator('#close-transfer').click();
        await expect(right.locator('#profile-sync-status')).toContainText('Synced');
        await expect(left.locator('#profile-sync-status')).toContainText('Synced');
        await a.setOffline(true); await b.setOffline(true);
        for (const page of [left, right]) await page.evaluate(() => {
            const s = JSON.parse(localStorage.getItem('bsharp_state')!);
            const p = s.profiles[s.current_profile];
            p.stats.identifications++; p.stats.correct++;
            p.stats.confusion_matrix = { red: { red: 1 } };
            p.adventures = { completions: { cat: 1 }, runs: {}, completion_ids: { cat: ['same-finished-run'] } };
            localStorage.setItem('bsharp_state', JSON.stringify(s));
        });
        await left.close(); await right.close();
        await a.setOffline(false); await b.setOffline(false);
        left = await a.newPage(); right = await b.newPage();
        await Promise.all([left.goto('/'), right.goto('/')]);
        await expect.poll(() => total(left)).toBe(2);
        await expect.poll(() => total(right)).toBe(2);
        await Promise.all([left.reload(), right.reload()]);
        await expect(left.locator('#profile-sync-status')).toContainText('Synced');
        await expect(right.locator('#profile-sync-status')).toContainText('Synced');
        expect(await total(left)).toBe(2); expect(await total(right)).toBe(2);
        for (const page of [left, right]) expect(await page.evaluate(() => {
            const s = JSON.parse(localStorage.getItem('bsharp_state')!);
            return s.profiles[s.current_profile].adventures.completions.cat;
        })).toBe(1);
    } finally { await a.close(); await b.close(); }
});
