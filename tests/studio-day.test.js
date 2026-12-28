import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DAY_KEY,MAX_BLOCKS,MAX_DAY,validDay,minutes,validatePlan,readPlan,summaryForDay,overlapIds} from '../js/studio-day.js';
const date='2026-12-28',task={name:'Документы',category:'Работа'};
const block=(extra={})=>({id:'b1',date,start:'09:00',end:'10:00',title:'План',task:{...task},actual:null,...extra});
const entry=(extra={})=>({day:date,mode:'countdown',kind:'countdown',duration:1800,task:{...task},...extra});
test('valid local date and same-day minute range',()=>{
 for(const v of ['2026-02-29','2026-13-01','2026-12-32','2026-1-01','2201-01-01',''])assert.equal(validDay(v),false);
 assert.equal(validDay('2024-02-29'),true);assert.equal(minutes('00:00'),0);assert.equal(minutes('23:59'),1439);assert.equal(minutes('24:00'),null);assert.equal(minutes('09:60'),null);
 for(const b of [block({start:'10:00'}),block({end:'08:00'}),block({actual:-1}),block({actual:1441}),block({actual:1.5}),block({title:' '}),block({task:{name:'',category:''}})])assert.throws(()=>validatePlan([b]));
 assert.deepEqual(validatePlan([block()]),[block()]);
});
test('reject corrupt data, sparse arrays, duplicate IDs and bounded plan; preserve all valid records',()=>{
 assert.throws(()=>validatePlan({}));assert.throws(()=>validatePlan(Array(1)));assert.throws(()=>validatePlan([block(),block()]));assert.throws(()=>validatePlan(Array.from({length:MAX_DAY+1},(_,i)=>block({id:'b'+i}))));assert.throws(()=>validatePlan(Array(MAX_BLOCKS+1)));
 assert.deepEqual(readPlan({load(key,fallback){assert.equal(key,DAY_KEY);return fallback;}}),{blocks:[],bad:false});assert.equal(readPlan({load:()=>[null]}).bad,true);assert.equal(readPlan({load(){throw Error()}}).bad,true);
});
test('overlap detection, touching endpoints do not overlap; covered time excludes overlapping minutes',()=>{
 const blocks=validatePlan([block(),block({id:'b2',start:'09:30',end:'11:00'}),block({id:'b3',start:'11:00',end:'12:00',actual:15}),block({id:'b4',date:'2026-12-29'})]);
 const s=summaryForDay(blocks,[],date);assert.deepEqual([...overlapIds(blocks)].sort(),['b1','b2']);assert.equal(s.planned,210);assert.equal(s.covered,180);assert.equal(s.manual,15);assert.equal(s.manualCount,1);
});
test('focus by unique linked task snapshot and completion day; breaks, unrelated category, training, missing task and invalid duration excluded',()=>{
 const blocks=validatePlan([block(),block({id:'b2',start:'11:00',end:'12:00',actual:20}),block({id:'b3',task:{name:'Документы',category:'Учёба'}})]);
 const history=[entry(),entry({mode:'pomodoro',kind:'focus',duration:1500}),entry({mode:'pomodoro',kind:'short',duration:300}),entry({mode:'pomodoro',kind:'long',duration:900}),entry({mode:'interval',duration:900}),entry({task:{name:'Документы',category:'Учёба'},duration:120}),entry({task:{name:'Документы',category:'Работа '},duration:600}),entry({task:null,duration:600}),entry({day:'2026-12-29',duration:5000}),entry({duration:NaN}),entry({duration:-10})];
 const s=summaryForDay(blocks,history,date);assert.equal(s.loggedFocus,3420);assert.equal(s.allFocus,4620);assert.equal(s.tasks.length,2);assert.equal(s.tasks[0].seconds,3300);assert.equal(s.tasks[0].count,2);assert.equal(s.tasks[1].seconds,120);assert.equal(s.manual,20);assert.equal(history.length,11);
});
test('empty day still shows all logged focus without attributing it to a nonexistent plan',()=>{
 const s=summaryForDay([], [entry()],date);assert.equal(s.planned,0);assert.equal(s.loggedFocus,0);assert.equal(s.allFocus,1800);assert.equal(s.rows.length,0);assert.equal(s.tasks.length,0);
});
