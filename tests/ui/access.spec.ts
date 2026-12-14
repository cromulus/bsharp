import {test,expect, type Page} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {createProfile,openProfilePanel} from './helpers';
async function owner(page:Page) {
    const server=resolve(__dirname,'../../server');
    const code=execFileSync('python3',['-c',"import sys;sys.path.insert(0,sys.argv[1]);import access;print(access.recovery_code(sys.argv[2]))",server,'/tmp/bsharp-access-e2e.sqlite3'],{encoding:'utf8'}).trim();
    const response=await page.request.post('/api/access/recover',{data:{code,label:'Parent phone'}});expect(response.status()).toBe(200);
    await page.goto('/');
}
test('QR request approval shares only the selected child, and either device can update it',async({browser})=>{
    const a=await browser.newContext(),b=await browser.newContext();
    const left=await a.newPage(),right=await b.newPage();
    try {
        await right.goto('/');await expect(right).toHaveURL(/access.html/);
        expect((await right.request.get('/bsharp.js',{maxRedirects:0})).status()).toBe(302);
        await owner(left);await createProfile(left,'Child A');await createProfile(left,'Child B');
        await openProfilePanel(left);
        // Share the currently selected Child B; Child A never enters the request.
        await left.locator('#open-access').click();await left.locator('#invite-profile').click();
        await expect(left.locator('#invitation-link')).toHaveValue(/#invite=/);
        await right.goto(await left.locator('#invitation-link').inputValue());
        await right.locator('#device-label').fill('Child B tablet');await right.locator('#access-form button').click();
        await expect(right.locator('#access-status')).toContainText('Waiting for approval');
        expect((await right.request.get('/api/access/session')).status()).toBe(401);
        await expect(left.locator('#access-requests')).toContainText('Child B tablet');
        await left.locator('#access-requests button').filter({hasText:'Approve'}).click();
        await expect(right.locator('#transfer-preview')).toContainText('Child B');
        await right.locator('#apply-transfer').click();
        await expect(right.locator('#profile-sync-status')).toContainText('Synced');
        await left.locator('#close-access').click();
        const childNames=await right.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('bsharp_state')!).profiles).map((p:any)=>p.name));
        expect(childNames).toContain('Child B');expect(childNames).not.toContain('Child A');
        await right.evaluate(()=>{const s=JSON.parse(localStorage.getItem('bsharp_state')!);s.profiles[s.current_profile].name='Child B updated';localStorage.setItem('bsharp_state',JSON.stringify(s));});
        await right.reload();
        await expect.poll(()=>left.evaluate(()=>{const s=JSON.parse(localStorage.getItem('bsharp_state')!);return s.profiles[s.current_profile].name;})).toBe('Child B updated');
        await left.evaluate(()=>{const s=JSON.parse(localStorage.getItem('bsharp_state')!);s.profiles[s.current_profile].name='Both directions';localStorage.setItem('bsharp_state',JSON.stringify(s));});
        await left.reload();
        await expect.poll(()=>right.evaluate(()=>{const s=JSON.parse(localStorage.getItem('bsharp_state')!);return s.profiles[s.current_profile].name;})).toBe('Both directions');
    } finally {await Promise.allSettled([a.close(),b.close()]);}
});
test('a separate-account QR requires approval and copies no child profiles',async({browser})=>{
    const a=await browser.newContext(),b=await browser.newContext();const left=await a.newPage(),right=await b.newPage();
    try {
        await owner(left);await createProfile(left,'Private child');await openProfilePanel(left);await left.locator('#open-access').click();await left.locator('#invite-account').click();
        await expect(left.locator('#invitation-link')).toHaveValue(/#invite=/);
        await right.goto(await left.locator('#invitation-link').inputValue());await right.locator('#access-form button').click();
        await expect(left.locator('#access-requests button').filter({hasText:'Approve'})).toBeVisible();await left.locator('#access-requests button').filter({hasText:'Approve'}).click();
        await expect(right.locator('#open-journey')).toBeVisible();
        const session=await (await right.request.get('/api/access/session')).json();expect(session.account).toBe(true);expect(session.profiles).toEqual([]);
        expect(await right.evaluate(()=>localStorage.getItem('bsharp_state'))).not.toContain('Private child');
    }finally{await Promise.allSettled([a.close(),b.close()]);}
});

test('general QR sharing preserves the inviter choice across request refreshes',async({browser})=>{
    const a=await browser.newContext(),b=await browser.newContext();const left=await a.newPage(),right=await b.newPage();
    try {
        await owner(left);await createProfile(left,'Chosen child');await createProfile(left,'Other child');await openProfilePanel(left);
        await left.locator('#open-access').click();await left.locator('#invite-account').click();
        await expect(left.locator('#invitation-link')).toHaveValue(/#invite=/);
        await right.goto(await left.locator('#invitation-link').inputValue());await right.locator('#access-kind').selectOption('sync');await right.locator('#access-form button').click();
        const choice=left.getByLabel('Child to share');await choice.selectOption({label:'Chosen child'});
        // The list refreshes every three seconds; it must not silently switch the child.
        await left.waitForTimeout(3500);await expect(choice.locator('option:checked')).toHaveText('Chosen child');
        await left.locator('#access-requests button').filter({hasText:'Approve'}).click();
        await expect(right.locator('#transfer-preview')).toContainText('Chosen child');
        await right.locator('#apply-transfer').click();
        const names=await right.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('bsharp_state')!).profiles).map((p:any)=>p.name));
        expect(names).toContain('Chosen child');expect(names).not.toContain('Other child');
    } finally {await Promise.allSettled([a.close(),b.close()]);}
});
