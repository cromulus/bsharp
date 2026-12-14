import { test, expect } from '@playwright/test';

test('named player completes a trail, keeps a sticker after reload, and can change player', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Listening adventures', exact: true }).click();
    await page.getByLabel('New player name').fill('Robin');
    await page.getByRole('button', { name: 'Add player', exact: true }).click();
    await expect(page.locator('#adventure-player')).toHaveText('Robin’s adventures');
    await page.getByRole('button', { name: /Pond hop/ }).click();
    for (let stop = 0; stop < 5; stop++) {
        await page.getByRole('button', { name: 'Listen to the mystery sound', exact: true }).click();
        await expect(page.locator('.adventure-choice').first()).toBeEnabled();
        const target = await page.evaluate(() => {
            const state = JSON.parse(localStorage.getItem('bsharp_state')!);
            const run = state.profiles[state.current_profile].adventures.runs.trail;
            return run.rounds[run.step].targets[0];
        });
        await page.locator(`.adventure-choice[data-color="${target}"]`).click();
    }
    await expect(page.locator('#adventure-result')).toContainText('Pond pal');
    await page.reload();
    await page.getByRole('button', { name: 'Listening adventures', exact: true }).click();
    await expect(page.getByLabel('Pond pal sticker, collected')).toBeVisible();
    await page.getByLabel('Player', { exact: true }).selectOption('100');
    await expect(page.getByLabel('Pond pal sticker, collected')).toHaveCount(0);
});

test('bubbles wait for listening and only matching bubbles pop; replay never advances', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Listening adventures', exact: true }).click();
    await page.getByRole('button', { name: /Bubble bay/ }).click();
    await expect(page.locator('.adventure-choice').first()).toBeDisabled();
    await page.getByRole('button', { name: 'Listen to the mystery sound', exact: true }).click();
    await expect(page.locator('.adventure-choice').first()).toBeEnabled();
    const target = await page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem('bsharp_state')!);
        return s.profiles[s.current_profile].adventures.runs.bubbles.rounds[0].targets[0];
    });
    const wrong = page.locator(`.adventure-choice:not([data-color="${target}"])`).first();
    await wrong.click();
    await expect(wrong).not.toHaveClass(/popped/);
    await expect(page.locator('#adventure-progress')).toHaveAttribute('aria-valuenow', '0');
    await page.getByRole('button', { name: 'Listen to the mystery sound', exact: true }).click();
    await expect(page.locator('#adventure-progress')).toHaveAttribute('aria-valuenow', '0');
    await page.locator(`.adventure-choice[data-color="${target}"]`).first().click();
    await expect(page.locator('.popped')).toHaveCount(1);
});
