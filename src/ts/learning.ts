import { createEmptyCard, fsrs, Rating, type Card } from 'ts-fsrs';
import { CHORDS_TONE, INSTRUMENTS } from './data';
export const LEARNING_VERSION = 'fsrs-5.4.2-v1';
export const THEMES = ['dinosaur', 'ocean', 'space'] as const;
export type Theme = typeof THEMES[number];
export interface ReviewEvent { id:string; item:string; slot:string; at:number; target:string; answer:string; eligible:boolean; scheduled?:boolean }
export interface Choice { id:string; at:number; theme:Theme; offered:Theme[] }
export interface Chapter { id:string; at:number; theme:Theme; prize:string; trials:string[]; image?:string; art_job?:string; joke?:string }
export interface JourneyRun { id:string; theme:Theme; goal:number; trials:string[]; current?:{id:string; color:string; item:string; slot:string; answer?:string}; intro?:string; joke?:string }
export interface LearningBook { events:ReviewEvent[]; choices:Choice[]; chapters:Chapter[]; run?:JourneyRun }
export function emptyLearning():LearningBook { return { events:[], choices:[], chapters:[] }; }
const scheduler=fsrs({enable_fuzz:false});
const order=(a:{at:number;id:string},b:{at:number;id:string})=>a.at-b.at || a.id.localeCompare(b.id);
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
function union<T extends {id:string}>(a:T[],b:T[]):T[] {
    const all=new Map<string,T>();
    for(const event of [...a,...b]) {
        const old=all.get(event.id);
        // Conflicting copies are selected deterministically, never counted twice.
        if(!old || JSON.stringify(event)<JSON.stringify(old)) all.set(event.id,copy(event));
    }
    return [...all.values()];
}
export function mergeLearning(a:LearningBook|undefined,b:LearningBook|undefined):LearningBook {
    const left=a??emptyLearning(),right=b??emptyLearning();
    const result:LearningBook={events:union(left.events,right.events).sort(order),choices:union(left.choices,right.choices).sort(order),chapters:union(left.chapters,right.chapters).sort(order)};
    const runs=[left.run,right.run].filter((r):r is JourneyRun=>!!r && !result.chapters.some(c=>c.id===r.id));
    result.run=runs.sort((x,y)=>y.trials.length-x.trials.length || y.id.localeCompare(x.id))[0];
    return result;
}
export function review(book:LearningBook,event:ReviewEvent):void {
    if(book.events.some(e=>e.id===event.id)) return;
    book.events.push(copy(event));
}
export function schedule(book:LearningBook|undefined,item:string):{card:Card;slot:string} {
    const groups=new Map<string,ReviewEvent[]>();
    for(const event of book?.events??[]) if(event.item===item && event.eligible && event.scheduled!==false) {
        const events=groups.get(event.slot)??[]; events.push(event); groups.set(event.slot,events);
    }
    const slots=[...groups.entries()].sort((a,b)=>Math.min(...a[1].map(e=>e.at))-Math.min(...b[1].map(e=>e.at)) || a[0].localeCompare(b[0]));
    let card=createEmptyCard(new Date(0));
    for(const [,events] of slots) {
        const at=Math.max(Math.min(...events.map(e=>e.at)),card.last_review?.getTime()??0);
        const grade=events.some(e=>e.answer!==e.target)?Rating.Again:Rating.Good;
        card=scheduler.next(card,new Date(at),grade).card;
    }
    return {card,slot:card.reps?`r${card.reps}`:'new'};
}
export function nextItem(book:LearningBook|undefined,colors:string[],instrument:string,now=Date.now()):{color:string;item:string;slot:string}|null {
    const entries=colors.map(color=>({color,item:`${instrument}:${color}`,state:schedule(book,`${instrument}:${color}`)}));
    const due=entries.filter(e=>e.state.card.reps && e.state.card.due.getTime()<=now).sort((a,b)=>a.state.card.due.getTime()-b.state.card.due.getTime() || a.color.localeCompare(b.color));
    const next=due[0]??entries.find(e=>!e.state.card.reps);
    return next?{color:next.color,item:next.item,slot:next.state.slot}:null;
}
export function recordPractice(book:LearningBook,instrument:string,target:string,answer:string,id:string,independent=true,at=Date.now()):void {
    const item=`${instrument}:${target}`,state=schedule(book,item);
    review(book,{id,item,slot:state.slot,at,target,answer,eligible:independent,scheduled:!state.card.reps||state.card.due.getTime()<=at});
}
export function learningSummary(book:LearningBook|undefined) {
    const responses=(book?.events??[]).filter(e=>e.eligible);
    const recent=responses.slice(-30);
    return {attempts:recent.length,first_correct:recent.filter(e=>e.answer===e.target).length,chapters:book?.chapters.length??0};
}
export function preferredThemes(book:LearningBook|undefined):Theme[] {
    const counts=Object.fromEntries(THEMES.map(t=>[t,0]));
    for(const choice of book?.choices??[]) counts[choice.theme]++;
    return [...THEMES].sort((a,b)=>counts[b]-counts[a] || THEMES.indexOf(a)-THEMES.indexOf(b));
}
export function validateLearning(value:unknown):LearningBook {
    const fail=():never=>{throw new Error('Invalid learning history.');};
    if(!value || typeof value!=='object') return fail();
    const b=value as LearningBook;
    const id=(v:unknown)=>typeof v==='string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(v);
    const at=(v:unknown)=>typeof v==='number' && Number.isFinite(v) && v>=0 && v<=Date.now()+86400000;
    const color=(v:string)=>Object.hasOwnProperty.call(CHORDS_TONE,v);
    if(!Array.isArray(b.events)||!Array.isArray(b.choices)||!Array.isArray(b.chapters)||b.events.length>50000||b.choices.length>10000||b.chapters.length>10000) fail();
    for(const e of b.events) {
        if(!e||!id(e.id)||!id(e.slot)||!at(e.at)||!color(e.target)||!color(e.answer)||typeof e.eligible!=='boolean'||(e.scheduled!==undefined&&typeof e.scheduled!=='boolean')||typeof e.item!=='string') fail();
        const [instrument,t,...extra]=e.item.split(':');
        if(extra.length||t!==e.target||!INSTRUMENTS.some(i=>i.id===instrument)) fail();
    }
    for(const c of b.choices) if(!c||!id(c.id)||!at(c.at)||!THEMES.includes(c.theme)||!Array.isArray(c.offered)||c.offered.length>3||!c.offered.includes(c.theme)||c.offered.some(t=>!THEMES.includes(t))) fail();
    for(const c of b.chapters) if(!c||!id(c.id)||!at(c.at)||!THEMES.includes(c.theme)||!['sticker','hat','picture'].includes(c.prize)||!Array.isArray(c.trials)||c.trials.length>100||c.trials.some(t=>!id(t))||(c.image!==undefined&&!id(c.image))||(c.art_job!==undefined&&!id(c.art_job))||(c.joke!==undefined&&(typeof c.joke!=='string'||c.joke.length>500))) fail();
    if(b.run) {
        const r=b.run;
        if(!id(r.id)||!THEMES.includes(r.theme)||!Number.isInteger(r.goal)||r.goal<1||r.goal>100||!Array.isArray(r.trials)||r.trials.length>r.goal||r.trials.some(t=>!id(t))) fail();
        if(r.current && (!id(r.current.id)||!color(r.current.color)||!id(r.current.slot)||!id(r.current.item)||(r.current.answer!==undefined&&!color(r.current.answer)))) fail();
        for(const s of [r.intro,r.joke]) if(s!==undefined&&(typeof s!=='string'||s.length>500)) fail();
    }
    return copy(b);
}
