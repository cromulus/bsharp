import {test,expect} from '@playwright/test';
import {createProfile} from './helpers';
test('a wrong first answer remains wrong after comparison, and the child chooses a saved prize',async({page})=>{
    await page.goto('/');await createProfile(page,'Little Listener');
    await page.locator('#open-journey').click();
    await page.locator('[data-theme="dinosaur"]').click();
    for(let i=0;i<5;i++) {
        if(await page.locator('#journey-prizes').isVisible())break;
        await page.locator('#journey-listen').click();
        await expect(page.locator('.journey-answer').first()).toBeEnabled();
        const target=await page.evaluate(()=>{
            const s=JSON.parse(localStorage.getItem('bsharp_state')!);return s.profiles[s.current_profile].learning.run.current.color;
        });
        const answer=i===0?(target==='red'?'yellow':'red'):target;
        await page.locator(`.journey-answer[data-color="${answer}"]`).click();
        if(i===0)await page.locator(`.journey-answer[data-color="${target}"]`).click();
        await page.locator('#journey-next').click();
    }
    await expect(page.locator('#journey-prizes')).toBeVisible();
    await page.locator('[data-prize="picture"]').click();
    await expect(page.locator('#journey-earned')).toBeVisible();
    const book=await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('bsharp_state')!);return s.profiles[s.current_profile].learning;});
    expect(book.events[0].target).not.toBe(book.events[0].answer);
    expect(book.chapters).toHaveLength(1);expect(book.chapters[0].prize).toBe('picture');
    await page.reload();await page.locator('#open-journey').click();
    await expect(page.locator('#journey-collection')).toContainText('Dinosaur garden');
});
