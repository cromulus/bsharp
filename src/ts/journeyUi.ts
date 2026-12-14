import { getCurrentProfile,saveState,STATE } from './state';
import { stopCurrentAudio,getSelectedColors } from './game';
import { getAudioFiles,audioFileElem,playMedia } from './audio';
import { emptyLearning,nextItem,review,learningSummary,preferredThemes,THEMES,type Theme,type Chapter } from './learning';
import { api,accessSession } from './access';
import { ensurePair,pairFor } from './sync';
const WORLD:Record<Theme,{name:string;icon:string;intro:string;joke:string}>={
    dinosaur:{name:'Dinosaur garden',icon:'🦕',intro:'Our little dinosaur is getting the music parade ready. Listen and help find the sounds!',joke:'What does a dinosaur put on its toast? Roar-malade!'},
    ocean:{name:'Bubble lagoon',icon:'🦦',intro:'Our otter is making a bubble parade. Listen and help find the sounds!',joke:'Why did the fish blush? It saw the ocean’s bottom!'},
    space:{name:'Moon train',icon:'🚂',intro:'The moon train is ready for the music parade. Listen and help find the sounds!',joke:'What do you call a train full of bubble gum? A chew-chew train!'},
};
const COLORS:Record<string,string>={red:'#f44336',yellow:'#ffe34b',blue:'#3278e8',black:'#252936',green:'#35ad67',orange:'#ff933b',purple:'#9859ce',pink:'#f68fb8',brown:'#9d6243',gray:'#929ca7',tan:'#d6b788',lightgreen:'#b4e495',lightpurple:'#d4b7f3',skyblue:'#8ddcf4'};
const PRIZES={sticker:{icon:'⭐',name:'Parade sticker'},hat:{icon:'🎩',name:'Silly hat'},picture:{icon:'🖼️',name:'My picture'}};
export function quietNarration():void { if('speechSynthesis' in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) window.speechSynthesis.cancel(); }
function speak(text:string):void {
    stopCurrentAudio();quietNarration();
    if(!('speechSynthesis' in window))return;
    // Only installed device voices: names and story text are not sent to a cloud speech service.
    const voices=speechSynthesis.getVoices().filter(v=>v.localService);
    const voice=voices.find(v=>v.lang.startsWith('en'))??voices[0];if(!voice)return;
    const utterance=new SpeechSynthesisUtterance(text);utterance.voice=voice;utterance.rate=.87;speechSynthesis.speak(utterance);
}
export function initJourney():void {
    const dialog=document.getElementById('journey-dialog') as HTMLDialogElement;
    const hub=document.getElementById('journey-hub')!,play=document.getElementById('journey-play')!,prizes=document.getElementById('journey-prizes')!,earned=document.getElementById('journey-earned')!;
    const message=document.getElementById('journey-message')!,answers=document.getElementById('journey-answers')!;
    const listen=document.getElementById('journey-listen') as HTMLButtonElement,next=document.getElementById('journey-next') as HTMLButtonElement;
    const title=document.getElementById('journey-title')!,intro=document.getElementById('journey-intro')!,character=document.getElementById('journey-character')!;
    let heard=false,generation=0;
    const book=()=>getCurrentProfile().learning??=emptyLearning();
    const show=(element:HTMLElement)=>{for(const e of [hub,play,prizes,earned])e.hidden=e!==element;};
    const save=()=>saveState();
    async function job(kind:'scene'|'image',chapter:string,theme:Theme,prize?:string):Promise<any> {
        if(accessSession?.legacy||!navigator.onLine)return null;
        // A shared profile is required; do not silently upload an unshared child's history to start a story.
        const pair=pairFor(getCurrentProfile().id);if(!pair)return null;
        const body={profile_id:pair.id,chapter,kind,theme,prize,name:getCurrentProfile().name,summary:learningSummary(book()),preferences:preferredThemes(book())};
        let response=await api('/api/ai/job','POST',body);
        if(kind==='image'&&response.id) {const saved=book().chapters.find(c=>c.id===chapter);if(saved){saved.art_job=response.id;save();}}
        const started=Date.now();
        while(response.status==='running'&&Date.now()-started<150000) {
            await new Promise(resolve=>setTimeout(resolve,2000));
            response=await api('/api/ai/job/'+response.id);
        }
        return response.status==='done'?response.result:null;
    }
    async function imageFor(chapter:Chapter,container:HTMLElement) {
        if(!chapter.image && chapter.art_job && navigator.onLine) {
            try {const result=await api('/api/ai/job/'+chapter.art_job);if(result.status==='done'&&result.result?.image){chapter.image=result.result.image;save();}}catch{}
        }
        if(!chapter.image)return;
        const url='/api/ai/media/'+chapter.image;
        try {
            const cache=await caches.open('bsharp-earned-art');
            let response=await cache.match(url);
            if(!response && navigator.onLine) {const fetched=await fetch(url,{credentials:'same-origin'});if(fetched.ok){await cache.put(url,fetched.clone());response=fetched;}}
            if(!response)return;
            const object=URL.createObjectURL(await response.blob());
            const img=document.createElement('img');img.src=object;img.alt=`${WORLD[chapter.theme].name} keepsake`;
            img.onload=()=>URL.revokeObjectURL(object);container.replaceChildren(img);
        }catch{/* An earned prize remains visible as its illustrated badge offline. */}
    }
    function collection() {
        const holder=document.getElementById('journey-collection')!;holder.replaceChildren();
        for(const chapter of [...book().chapters].reverse()) {
            const card=document.createElement('div');card.className='journey-keepsake';
            const art=document.createElement('span');art.className='keepsake-art';art.textContent=`${WORLD[chapter.theme].icon} ${PRIZES[chapter.prize as keyof typeof PRIZES].icon}`;
            const label=document.createElement('p');label.textContent=`${WORLD[chapter.theme].name} · ${PRIZES[chapter.prize as keyof typeof PRIZES].name}`;
            card.append(art,label);holder.append(card);void imageFor(chapter,art);
        }
    }
    function home() {
        generation++;stopCurrentAudio();quietNarration();show(hub);collection();
        const holder=document.getElementById('journey-worlds')!;holder.replaceChildren();
        const due=nextItem(book(),getSelectedColors(),getCurrentProfile().current_instrument);
        document.getElementById('journey-rest')!.hidden=!!due||!!book().run;
        for(const theme of preferredThemes(book())) {
            const button=document.createElement('button');button.className='world-card';button.dataset.theme=theme;
            const icon=document.createElement('span');icon.textContent=WORLD[theme].icon;icon.setAttribute('aria-hidden','true');
            const name=document.createElement('strong');name.textContent=WORLD[theme].name;button.append(icon,name);
            button.setAttribute('aria-label',WORLD[theme].name);button.disabled=!due && !book().run;
            button.onclick=()=>begin(theme);holder.append(button);
        }
        const resume=document.getElementById('journey-resume') as HTMLButtonElement;resume.hidden=!book().run;
        resume.onclick=()=>{if(book().run)begin(book().run!.theme);};
    }
    function begin(theme:Theme) {
        const b=book();
        if(!b.run) {
            if(!nextItem(b,getSelectedColors(),getCurrentProfile().current_instrument))return;
            b.run={id:crypto.randomUUID(),theme,goal:Math.min(5,getCurrentProfile().target_number),trials:[]};
            b.choices.push({id:crypto.randomUUID(),at:Date.now(),theme,offered:[...THEMES]});save();
            const id=b.run.id,profileId=getCurrentProfile().id;
            void job('scene',id,theme).then(result=>{
                const profile=STATE.profiles[profileId];
                if(result&&profile?.learning?.run?.id===id) {profile.learning.run.intro=result.intro;profile.learning.run.joke=result.joke;save();}
            }).catch(()=>{});
        }
        title.textContent=WORLD[b.run.theme].name;character.textContent=WORLD[b.run.theme].icon;
        intro.textContent=b.run.intro??`${getCurrentProfile().name}, ${WORLD[b.run.theme].intro}`;
        document.getElementById('journey-speak')!.onclick=()=>speak(b.run?.intro??intro.textContent!);
        speak(intro.textContent!);round();
    }
    function round() {
        const run=book().run;if(!run)return;
        if(!run.current) {
            const item=nextItem(book(),getSelectedColors(),getCurrentProfile().current_instrument);
            if(run.trials.length>=run.goal||!item) {finish();return;}
            run.current={id:crypto.randomUUID(),...item};save();
        }
        show(play);heard=false;generation++;next.hidden=run.current.answer===undefined;listen.disabled=false;
        message.textContent=run.current.answer===undefined?'Listen, then choose.':'Compare the sounds, or continue.';
        document.getElementById('journey-trail')!.textContent='● '.repeat(run.trials.length)+'○ '.repeat(Math.max(0,run.goal-run.trials.length));
        answers.replaceChildren();
        for(const color of getSelectedColors()) {
            const button=document.createElement('button');button.type='button';button.className='journey-answer';button.dataset.color=color;button.style.setProperty('--sound-color',COLORS[color]);
            button.setAttribute('aria-label',color+' sound');button.innerHTML='<span aria-hidden="true">♫</span>';
            button.disabled=run.current.answer===undefined;
            if(run.current.answer!==undefined) {button.classList.toggle('answer-correct',color===run.current.color);button.classList.toggle('answer-picked',color===run.current.answer);}
            button.onclick=()=>choose(color);answers.append(button);
        }
    }
    function sound(color:string,onStarted:()=>void) {
        quietNarration();stopCurrentAudio();
        const file=getAudioFiles(getCurrentProfile().current_instrument).get(color)?.[0];
        if(!file){message.textContent='This sound is unavailable. Ask a grown-up to choose another instrument.';return;}
        playMedia(audioFileElem(file,()=>{}),onStarted,()=>{listen.disabled=false;message.textContent='Tap the speaker to try again.';});
    }
    listen.onclick=()=>{
        const current=book().run?.current;if(!current)return;const epoch=generation;
        listen.disabled=true;sound(current.color,()=>{if(epoch!==generation||!dialog.open)return;heard=true;listen.disabled=false;answers.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=false);message.textContent='Which sound did you hear?';});
    };
    function choose(answer:string) {
        const run=book().run,current=run?.current;if(!run||!current||(!heard&&current.answer===undefined))return;
        if(current.answer===undefined) {
            current.answer=answer;
            review(book(),{id:current.id,item:current.item,slot:current.slot,at:Date.now(),target:current.color,answer,eligible:getSelectedColors().length>1});
            run.trials.push(current.id);save();
            message.textContent=answer===current.color?'You found it!':'Listen to this one, then compare with the checked sound.';
        }
        sound(answer,()=>{});next.hidden=false;
        for(const button of answers.querySelectorAll<HTMLButtonElement>('button')) {
            button.classList.toggle('answer-correct',button.dataset.color===current.color);button.classList.toggle('answer-picked',button.dataset.color===current.answer);
        }
    }
    next.onclick=()=>{if(!book().run?.current?.answer)return;stopCurrentAudio();delete book().run!.current;save();round();};
    function finish() {
        const run=book().run;if(!run)return;
        if(!run.trials.length){delete book().run;save();home();return;}
        show(prizes);quietNarration();speak('You helped the music parade! Choose your prize.');
        const holder=document.getElementById('journey-prize-options')!;holder.replaceChildren();
        for(const [id,info] of Object.entries(PRIZES)) {
            const button=document.createElement('button');button.className='world-card';button.dataset.prize=id;
            const icon=document.createElement('span');icon.textContent=info.icon;const name=document.createElement('strong');name.textContent=info.name;button.append(icon,name);button.onclick=()=>award(id);holder.append(button);
        }
    }
    function award(prize:string) {
        const run=book().run;if(!run)return;
        const chapter:Chapter={id:run.id,theme:run.theme,at:Date.now(),prize,trials:[...run.trials],joke:run.joke??WORLD[run.theme].joke};
        if(!book().chapters.some(c=>c.id===run.id))book().chapters.push(chapter);
        delete book().run;save();show(earned);
        const art=document.getElementById('journey-earned-art')!;art.textContent=`${WORLD[chapter.theme].icon} ${PRIZES[chapter.prize as keyof typeof PRIZES].icon}`;
        document.getElementById('journey-joke')!.textContent=chapter.joke!;
        document.getElementById('journey-hear-joke')!.onclick=()=>speak(chapter.joke!);
        speak('Your prize is saved in your collection. Thank you for listening!');
        const profileId=getCurrentProfile().id;
        void job('image',chapter.id,chapter.theme,prize).then(result=>{
            if(result?.image) {const saved=STATE.profiles[profileId]?.learning?.chapters.find(c=>c.id===chapter.id);if(saved){saved.image=result.image;save();if(!earned.hidden)void imageFor(saved,art);}}
        }).catch(()=>{});
    }
    document.getElementById('open-journey')!.onclick=()=>{stopCurrentAudio();dialog.showModal();home();};
    document.getElementById('close-journey')!.onclick=()=>dialog.close();
    document.getElementById('journey-done')!.onclick=()=>dialog.close();
    document.getElementById('journey-home')!.onclick=home;
    dialog.addEventListener('close',()=>{generation++;stopCurrentAudio();quietNarration();});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)quietNarration();});
}
