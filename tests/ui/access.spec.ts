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

test.describe('installed app approval migration',()=>{
    test.use({serviceWorkers:'allow'});
    test('old navigation cache reaches owner QR and preserves profiles, then caches approved practice',async({page,context})=>{
        const {writeFile,unlink}=await import('node:fs/promises');
        const legacy=resolve(__dirname,'../../dist/legacy-sw.js');
        await writeFile(legacy,`self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(Promise.resolve(new Response('<!doctype html><script>navigator.serviceWorker.register("/sw.js",{updateViaCache:"none"})</script>',{headers:{'Content-Type':'text/html'}})));});`);
        try {
            const server=resolve(__dirname,'../../server');
            const recovery=()=>execFileSync('python3',['-c','import sys;sys.path.insert(0,sys.argv[1]);import access;print(access.recovery_code(sys.argv[2]))',server,'/tmp/bsharp-access-e2e.sqlite3'],{encoding:'utf8'}).trim();
            const first=recovery();expect((await page.request.post('/api/access/recover',{data:{code:first,label:'Existing phone'}})).status()).toBe(200);
            // Public landing page has no automatic worker registration.
            await page.goto('/access.html#invite=placeholder');
            await page.evaluate(async()=>{
                localStorage.setItem('migration-progress','saved child progress');
                await navigator.serviceWorker.register('/legacy-sw.js');await navigator.serviceWorker.ready;
            });
            await expect.poll(()=>page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL)).toContain('legacy-sw.js');
            await context.clearCookies();
            await page.goto('/access.html#recover='+recovery());
            await expect.poll(()=>page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL),{timeout:30000}).toContain('/sw.js');
            // Existing installed releases need one refresh to use the replacement worker.
            await page.reload();
            await expect(page.locator('#access-title')).toHaveText('Connect your owner device',{timeout:30000});
            expect(await page.evaluate(()=>localStorage.getItem('migration-progress'))).toBe('saved child progress');
            await page.locator('#access-form button').click();
            await expect(page.locator('#offline-status')).toHaveText('Ready for offline practice',{timeout:60000});
            await page.reload();
            expect(await page.evaluate(()=>localStorage.getItem('migration-progress'))).toBe('saved child progress');
            expect(await page.evaluate(async()=>{const r=await fetch('static/chords/piano/ceg_red_short.mp3',{headers:{Range:'bytes=0-99'}});return {status:r.status,size:(await r.arrayBuffer()).byteLength};})).toEqual({status:206,size:100});
            // Even an active offline worker must send approval navigation to the server.
            await page.goto('/access.html#invite=another-placeholder');await expect(page.locator('#access-form')).toBeVisible();
        } finally {await unlink(legacy);}
    });
});

test('a generated opening appears in the current story without restarting its listening trial',async({page})=>{
    await owner(page);await createProfile(page,'Fictional Listener');await openProfilePanel(page);
    await page.locator('#open-access').click();await page.locator('#ai-enabled').check();
    await expect(page.locator('#ai-config-status')).toContainText('Personalization enabled');
    await page.locator('#close-access').click();await page.locator('#hamburger-link').click({force:true});
    await page.route('**/api/ai/job',route=>route.fulfill({json:{id:'fictional-scene',status:'done',result:{intro:'Fictional Listener, the dinosaur parade is ready for your help!',joke:'A tiny dinosaur wore a giant hat.'}}}));
    await page.locator('#open-journey').click();await page.locator('[data-theme="dinosaur"]').click();
    await expect(page.locator('#journey-intro')).toHaveText('Fictional Listener, the dinosaur parade is ready for your help!');
    await expect(page.locator('#journey-play')).toBeVisible();
    const book=await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('bsharp_state')!);return s.profiles[s.current_profile].learning;});
    expect(book.events).toHaveLength(0);expect(book.run.trials).toHaveLength(0);
});

test('late OpenAI narration cannot interrupt a chord and a replay uses cached audio',async({page})=>{
    await page.addInitScript(()=>{
        (window as any).playedSources=[];
        HTMLMediaElement.prototype.play=function(){(window as any).playedSources.push(this.src);return Promise.resolve();};
    });
    await owner(page);await createProfile(page,'Voice Listener');await openProfilePanel(page);
    await page.locator('#open-access').click();await page.locator('#ai-enabled').check();await expect(page.locator('#ai-config-status')).toContainText('Personalization enabled');
    await page.locator('#close-access').click();await page.locator('#hamburger-link').click({force:true});
    let completed=false,speechRequests=0,mediaFetched=false;
    await page.route('**/api/ai/job',route=>{
        if(route.request().postDataJSON().kind==='speech'){speechRequests++;return route.fulfill({json:{id:'voice-test',status:'running'}});}
        return route.fulfill({json:{status:'unavailable'}});
    });
    await page.route('**/api/ai/job/voice-test',route=>route.fulfill({json:completed?{id:'voice-test',status:'done',result:{audio:'voice-test'}}:{id:'voice-test',status:'running'}}));
    await page.route('**/api/ai/media/voice-test',route=>{mediaFetched=true;return route.fulfill({contentType:'audio/wav',body:Buffer.from('cached-voice-test')});});
    await page.locator('#open-journey').click();await page.locator('[data-theme="dinosaur"]').click();await expect.poll(()=>speechRequests).toBe(1);
    await page.locator('#journey-listen').click();completed=true;await expect.poll(()=>mediaFetched).toBe(true);
    await page.waitForTimeout(100);
    expect(await page.evaluate(()=>(window as any).playedSources.some((s:string)=>s.startsWith('blob:')))).toBe(false);
    await page.locator('#journey-speak').click();
    await expect.poll(()=>page.evaluate(()=>(window as any).playedSources.some((s:string)=>s.startsWith('blob:')))).toBe(true);
    expect(speechRequests).toBe(1);
});

test('the invitation paste field and open button remain above an overlaid mobile keyboard',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.addInitScript(()=>{
        let height=844;
        const viewport=new EventTarget();
        Object.defineProperties(viewport,{height:{get:()=>height},offsetTop:{get:()=>0}});
        Object.defineProperty(window,'visualViewport',{value:viewport});
        (window as any).showTestKeyboard=()=>{height=344;viewport.dispatchEvent(new Event('resize'));};
    });
    await page.goto('/access.html');
    await page.locator('summary').click();
    const input=page.locator('#invitation-paste');
    await input.fill('https://example.test/access.html#invite=example');
    await page.evaluate(()=>(window as any).showTestKeyboard());
    await expect.poll(async()=>{
        const field=await input.boundingBox(),button=await page.locator('#open-invitation').boundingBox();
        return !!field&&!!button&&field.y>=12&&button.y+button.height<=332;
    }).toBe(true);
    await expect(input).toHaveValue('https://example.test/access.html#invite=example');
});
