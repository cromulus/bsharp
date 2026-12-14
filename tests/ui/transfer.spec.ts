import { test, expect, Page } from '@playwright/test';
import jsQR from 'jsqr';
import { openProfilePanel, createProfile } from './helpers';

async function generate(page: Page) {
    await openProfilePanel(page);
    await page.locator('#open-transfer').click();
    await page.locator('#transfer-sync').uncheck();
    await page.locator('#generate-transfer').click();
    await expect(page.locator('#transfer-qr')).toBeVisible();
    const pixels = await page.locator('#transfer-qr').evaluate((canvas: HTMLCanvasElement) => ({
        width: canvas.width, height: canvas.height,
        data: Array.from(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data),
    }));
    const decoded = jsQR(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
    expect(decoded).not.toBeNull();
    return decoded!.data;
}

test('QR transfers progress between browsers, with preview, cancel, create and targeted replace', async ({ page, browser }) => {
    await page.goto('/');
    await createProfile(page, 'Alice');
    await page.evaluate(() => {
        const state = JSON.parse(localStorage.getItem('bsharp_state')!);
        const p = state.profiles[state.current_profile];
        p.target_number = 37;
        p.stats.correct = 3;
        p.stats.identifications = 4;
        p.stats.confusion_matrix = { red: { red: 3, yellow: 1 } };
        localStorage.setItem('bsharp_state', JSON.stringify(state));
        localStorage.setItem('bsharp_session_history', JSON.stringify({ [p.id]: { yellow: [p.stats] } }));
    });
    await page.reload();
    const link = await generate(page);
    const receiver = await browser.newContext({ baseURL: 'http://localhost:8080' });
    const other = await receiver.newPage();
    await other.goto('/');
    await createProfile(other, 'Local');
    const before = await other.evaluate(() => localStorage.getItem('bsharp_state'));
    await other.goto(link);
    await expect(other.locator('#transfer-preview')).toContainText('Alice');
    await expect(other.locator('#transfer-target')).toHaveValue('new');
    await expect(other).not.toHaveURL(/bsharp-transfer/);
    await other.locator('#close-transfer').click();
    expect(await other.evaluate(() => localStorage.getItem('bsharp_state'))).toBe(before);
    await other.goto(link);
    await other.locator('#apply-transfer').click();
    await expect(other.locator('#profile-text')).toHaveText('Alice');
    const imported = await other.evaluate(() => JSON.parse(localStorage.getItem('bsharp_state')!));
    expect(imported.profiles[102].target_number).toBe(37);
    expect(imported.profiles[101].name).toBe('Local');
    await other.goto(link);
    await other.locator('#transfer-target').selectOption('101');
    await expect(other.locator('#apply-transfer')).toBeDisabled();
    await other.locator('#confirm-replace').check();
    await other.locator('#apply-transfer').click();
    await expect(other.locator('#profile-text')).toHaveText('Local');
    const replaced = await other.evaluate(() => ({
        state: JSON.parse(localStorage.getItem('bsharp_state')!), history: JSON.parse(localStorage.getItem('bsharp_session_history')!),
    }));
    expect(Object.keys(replaced.state.profiles)).toHaveLength(3);
    expect(replaced.state.profiles[101].target_number).toBe(37);
    expect(replaced.history[101].yellow[0].correct).toBe(3);
    await receiver.close();
});

test('invalid transfer does not offer an import or change profiles', async ({ page }) => {
    await page.goto('/#bsharp-transfer=1.bad');
    await expect(page.locator('#transfer-status')).toContainText('Could not');
    await expect(page.locator('#apply-transfer')).toBeHidden();
    const state = await page.evaluate(() => JSON.parse(localStorage.getItem('bsharp_state')!));
    expect(Object.keys(state.profiles)).toEqual(['100']);
});

test('failed storage write restores history and permits retry without replacing other profiles', async ({ page }) => {
    await page.goto('/');
    await createProfile(page, 'Local');
    const payload = await page.evaluate(() => {
        const state = JSON.parse(localStorage.getItem('bsharp_state')!);
        const profile = { ...state.profiles[101], name: 'Incoming', target_number: 43 };
        return JSON.stringify({ transfer_version: 1, format_version: 1, state: { profiles: { 101: profile } }, history: {} });
    });
    await openProfilePanel(page);
    await page.locator('#open-transfer').click();
    await page.locator('#receive-transfer-file').setInputFiles({ name: 'transfer.json', mimeType: 'application/json', buffer: Buffer.from(payload) });
    await expect(page.locator('#transfer-preview')).toContainText('Incoming');
    const before = await page.evaluate(() => {
        const snapshot = { state: localStorage.getItem('bsharp_state'), history: localStorage.getItem('bsharp_session_history') };
        const original = Storage.prototype.setItem;
        let fail = true;
        Storage.prototype.setItem = function(key, value) {
            if (key === 'bsharp_state' && fail) { fail = false; throw new DOMException('Device storage full', 'QuotaExceededError'); }
            return original.call(this, key, value);
        };
        return snapshot;
    });
    await page.locator('#apply-transfer').click();
    await expect(page.locator('#transfer-status')).toContainText('Could not');
    expect(await page.evaluate(() => ({ state: localStorage.getItem('bsharp_state'), history: localStorage.getItem('bsharp_session_history') }))).toEqual(before);
    await page.locator('#apply-transfer').click();
    await expect(page.locator('#profile-text')).toHaveText('Incoming');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bsharp_state')!).profiles[101].name)).toBe('Local');
});

test('large histories use a lossless file fallback', async ({ page }) => {
    await page.goto('/');
    await createProfile(page, 'Long history');
    await page.evaluate(() => {
        const state = JSON.parse(localStorage.getItem('bsharp_state')!);
        const stats = state.profiles[101].stats;
        const sessions = Array.from({ length: 600 }, (_, i) => ({ ...stats, start_time: 100000 + i * 3600,
            updated_time: 100001 + i * 3600, correct: i % 11, identifications: 25, done: true }));
        localStorage.setItem('bsharp_session_history', JSON.stringify({ 101: { yellow: sessions } }));
    });
    await page.reload();
    await openProfilePanel(page);
    await page.locator('#open-transfer').click();
    await page.locator('#transfer-sync').uncheck();
    await page.locator('#generate-transfer').click();
    await expect(page.locator('#transfer-qr-help')).toContainText('too large for one QR');
    await expect(page.locator('#transfer-qr')).toBeHidden();
    const download = page.waitForEvent('download');
    await page.locator('#download-transfer').click();
    const file = await download;
    await page.locator('#receive-transfer-file').setInputFiles((await file.path())!);
    await expect(page.locator('#transfer-preview')).toContainText('600 saved sessions');
    await expect(page.locator('#transfer-name')).toHaveValue('Long history (2)');
    await page.locator('#apply-transfer').click();
    await expect(page.locator('#profile-text')).toHaveText('Long history (2)');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bsharp_session_history')!)[102].yellow.length)).toBe(600);
});

test('progress changed in another tab is never overwritten from a stale preview', async ({ page }) => {
    await page.goto('/');
    await createProfile(page, 'Original');
    const link = await generate(page);
    await page.locator('#close-transfer').click();
    await page.goto(link);
    await expect(page.locator('#transfer-preview')).toContainText('Original');
    await page.evaluate(() => {
        const state = JSON.parse(localStorage.getItem('bsharp_state')!);
        state.profiles[101].target_number = 99;
        localStorage.setItem('bsharp_state', JSON.stringify(state));
    });
    await page.locator('#apply-transfer').click();
    await expect(page.locator('#transfer-status')).toContainText('Progress changed');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bsharp_state')!).profiles[101].target_number)).toBe(99);
    await page.locator('#close-transfer').click();
    await page.goto(link);
    await expect(page.locator('#transfer-status')).toContainText('another window');
    await expect(page.locator('#apply-transfer')).toBeHidden();
});
