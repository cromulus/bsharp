import { describe, it, expect } from 'vitest';
import { createEmptyCard, fsrs, Rating } from 'ts-fsrs';
import { schedule, mergeLearning, review, nextItem, validateLearning, type LearningBook } from '../../src/ts/learning';
const now=Date.UTC(2026,11,14,12);
const item='piano_1:red';
describe('spaced listening',()=>{
    it('uses the reference FSRS outcome for a first correct answer, and keeps correction ungraded',()=>{
        const book:LearningBook={events:[],choices:[],chapters:[]};
        review(book,{id:'a',item,slot:'new',at:now,target:'red',answer:'red',eligible:true});
        const expected=fsrs({enable_fuzz:false}).next(createEmptyCard(new Date(now)),new Date(now),Rating.Good).card;
        expect(schedule(book,item).card).toEqual(expected);
        review(book,{id:'b',item,slot:'new',at:now+1000,target:'red',answer:'red',eligible:false});
        expect(schedule(book,item).card).toEqual(expected);
    });
    it('keeps independent offline answers but schedules a shared review slot once, with a miss taking precedence',()=>{
        const a:LearningBook={events:[],choices:[],chapters:[]};
        const b:LearningBook={events:[],choices:[],chapters:[]};
        review(a,{id:'a',item,slot:'new',at:now,target:'red',answer:'red',eligible:true});
        review(b,{id:'b',item,slot:'new',at:now+100,target:'red',answer:'yellow',eligible:true});
        const joined=mergeLearning(a,b);
        expect(joined.events).toHaveLength(2);
        const result=schedule(joined,item);
        expect(result.card.reps).toBe(1);
        expect(result.card.due.getTime()).toBeLessThan(schedule(a,item).card.due.getTime());
        expect(schedule(mergeLearning(b,a),item)).toEqual(result);
        expect(mergeLearning(joined,a).events).toHaveLength(2);
    });
    it('offers due sounds before new sounds and no scored review before it is due',()=>{
        const book:LearningBook={events:[],choices:[],chapters:[]};
        review(book,{id:'a',item,slot:'new',at:now,target:'red',answer:'red',eligible:true});
        expect(nextItem(book,['red'],'piano_1',now+1)).toBeNull();
        expect(nextItem(book,['red','yellow'],'piano_1',now+1)?.color).toBe('yellow');
        expect(nextItem(book,['red','yellow'],'piano_1',now+86400000)?.color).toBe('red');
    });
    it('rejects invalid imported learning data instead of trusting scheduler state',()=>{
        expect(()=>validateLearning({events:[{id:'x',at:NaN}],choices:[],chapters:[]})).toThrow();
    });
});
