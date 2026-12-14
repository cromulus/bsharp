import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        (window as any).__bsharp_test_deterministic_color = 'red';
        (window as any).__playedSources = [];
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            (window as any).__playedSources.push(this.getAttribute('src'));
            return play.call(this);
        };
    });
    await page.goto('/');
});

test('answer taps sound immediately; later taps compare without moving the pick or score', async ({ page }) => {
    await page.locator('#play-button').click();
    await expect(page.locator('body')).toHaveAttribute('data-stage', 'choose');
    const mystery = await page.evaluate(() => (window as any).__playedSources[0]);
    await page.locator('#yellow-flag').click();
    await expect(page.locator('#yellow-flag')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#yellow-flag .pick-badge')).toBeVisible();
    await expect(page.locator('#next-chord')).toBeEnabled();
    await expect(page.locator('#red-flag .flag')).toHaveClass(/flag-correct/);
    expect(await page.evaluate(() => (window as any).__playedSources.at(-1))).toContain('_yellow_');
    await expect(page.locator('#yellow-flag')).toHaveAttribute('aria-disabled', 'false');
    await page.locator('#yellow-flag').press('Space');
    await page.locator('#red-flag').press('Enter');
    await expect(page.locator('body')).toHaveAttribute('data-stage', 'correction');
    expect(await page.evaluate(() => (window as any).__playedSources.at(-1))).toBe(mystery);
    await page.locator('#yellow-flag').click();
    await expect(page.locator('#yellow-flag')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#stats-total')).toHaveText('1');
    await expect(page.locator('#stats-correct')).toHaveText('0');
    await page.locator('#next-chord').click();
    await expect(page.locator('.answer-selected')).toHaveCount(0);
    await expect(page.locator('.preview-playing')).toHaveCount(0);
});

test('a correct answer also plays and leaves every color available to compare', async ({ page }) => {
    await page.locator('#play-button').click();
    await expect(page.locator('body')).toHaveAttribute('data-stage', 'choose');
    await page.locator('#red-flag').click();
    await expect(page.locator('#red-flag')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => (window as any).__playedSources.length)).toBe(2);
    await page.locator('#yellow-flag').click();
    expect(await page.evaluate(() => (window as any).__playedSources.at(-1))).toContain('_yellow_');
    await expect(page.locator('#stats-total')).toHaveText('1');
    await expect(page.locator('#stats-correct')).toHaveText('1');
    await expect(page.locator('#next-chord')).toBeEnabled();
});


test('Next is large and immediately skips a wrong answer without hearing the match', async ({ page }) => {
    await page.locator('#play-button').click();
    await expect(page.locator('body')).toHaveAttribute('data-stage', 'choose');
    await page.locator('#yellow-flag').click();
    const next = page.locator('#next-chord');
    await expect(next).toBeEnabled();
    const size = await next.boundingBox();
    expect(size!.width).toBeGreaterThanOrEqual(80);
    expect(size!.height).toBeGreaterThanOrEqual(80);
    await next.click();
    await expect(page.locator('body')).toHaveAttribute('data-stage', 'choose');
    await expect(page.locator('#stats-total')).toHaveText('1');
});
