import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWorkEntry, workCalculation, normalizeWorkEntries, summarizeWork, overlapsWork, workCsv, workCsvCell, WORKLOG_LIMIT } from '../js/studio-worklog.js';
const entry=(overrides={})=>({id:'shift-1',date:'2026-03-10',start:'09:00',end:'18:00',overnight:false,breakMinutes:60,regularMinutes:480,rate:200,multiplier:1.5,note:'',...overrides});
test('regular and overtime split from actual minutes after break; gross estimate uses supplied multiplier',()=>{
  const result=workCalculation(entry({end:'20:30',rate:200,multiplier:2}));
  assert.deepEqual(result,{minutes:630,regularMinutes:480,overtimeMinutes:150,estimatedPay:2600});
  assert.deepEqual(workCalculation(entry({regularMinutes:600})),{minutes:480,regularMinutes:480,overtimeMinutes:0,estimatedPay:1600});
  assert.equal(workCalculation(entry({regularMinutes:0})).estimatedPay,2400);
});
test('overnight explicit, exactly 24h allowed, invalid dates/times/breaks refused',()=>{
  const night=entry({start:'22:00',end:'06:00',overnight:true,breakMinutes:30,regularMinutes:360});
  assert.equal(workCalculation(night).minutes,450);
  assert.equal(workCalculation(night).overtimeMinutes,90);
  assert.equal(validateWorkEntry({...night,overnight:false}),null);
  assert.equal(workCalculation(entry({end:'09:00',overnight:true,breakMinutes:0})).minutes,1440);
  for(const x of [{date:'2026-02-29'},{date:'2026-13-01'},{start:'24:00'},{end:'09:00'},{overnight:true},{breakMinutes:540},{breakMinutes:-1},{regularMinutes:1441},{rate:-1},{rate:Infinity},{rate:12.345},{multiplier:.5},{multiplier:11},{note:'a\u0000'},{id:'../file'}]){
    assert.equal(validateWorkEntry(entry(x)),null,JSON.stringify(x));
  }
});
test('cross-midnight overlaps, adjacency and duplicate protection',()=>{
  const night=entry({id:'night',start:'22:00',end:'06:00',overnight:true});
  const collision=entry({id:'collision',date:'2026-03-11',start:'05:59',end:'10:00',breakMinutes:0});
  const after=entry({id:'after',date:'2026-03-11',start:'06:00',end:'10:00',breakMinutes:0});
  assert.ok(overlapsWork(night,collision));assert.ok(!overlapsWork(night,after));
  assert.deepEqual(normalizeWorkEntries([night,collision,after,{...after},null,entry({date:'bad'})]).map(x=>x.id),['night','after']);
});
test('overnight belongs to starting date; period is inclusive and summary counts unknown pay separately',()=>{
  const night=entry({id:'night',date:'2026-03-10',start:'22:00',end:'06:00',overnight:true,breakMinutes:30,regularMinutes:360,rate:null});
  const after=entry({id:'after',date:'2026-03-11',start:'06:00',end:'08:00',breakMinutes:0,regularMinutes:60,rate:100,multiplier:2});
  const summary=summarizeWork([night,after],'2026-03-10','2026-03-11');
  assert.equal(summary.entries,2);assert.equal(summary.minutes,570);assert.equal(summary.regularMinutes,420);
  assert.equal(summary.overtimeMinutes,150);assert.equal(summary.estimatedPay,300);assert.equal(summary.unknownPayCount,1);
  assert.equal(summarizeWork([night,after],'2026-03-11','2026-03-11').minutes,120);
  assert.equal(summarizeWork([night,after],'2026-03-10','2026-03-10').unknownPayCount,1);
  assert.throws(()=>summarizeWork([],'2026-03-11','2026-03-10'),/period/);
  assert.throws(()=>summarizeWork([],'2026-02-29'),/period/);
});
test('rate absent is not zero rate; known cents rounded per shift',()=>{
  assert.equal(workCalculation(entry({rate:null})).estimatedPay,null);
  assert.equal(workCalculation(entry({rate:0})).estimatedPay,0);
  const tiny=entry({start:'09:00',end:'09:01',breakMinutes:0,regularMinutes:1,rate:1.5});
  assert.equal(workCalculation(tiny).estimatedPay,.03);
  const s=summarizeWork([tiny,{...tiny,id:'second',date:'2026-03-11'}]);
  assert.equal(s.estimatedPay,.06);
  assert.equal(s.unknownPayCount,0);
});
test('CSV exports selected date range with empty unknown rate, quote escaping and formula guard',()=>{
  const unknown=entry({rate:null,note:' =HYPERLINK("test")'});
  const known=entry({id:'known',date:'2026-03-11',rate:100,note:'a"b'});
  const csv=workCsv([unknown,known],'2026-03-10','2026-03-10','en');
  assert.ok(csv.startsWith('\uFEFF"Start date"'));
  assert.ok(csv.includes('"2026-03-10","09:00","18:00","0","60","480","0","480","","1.5","","\' =HYPERLINK(""test"")"'));
  assert.ok(!csv.includes('2026-03-11'));
  assert.equal(workCsvCell('a"b'),'"a""b"');
  for(const text of ['=1+2','+SUM(1)','\u200b-1+2',' @evil','\ttext','＠cmd'])assert.ok(workCsvCell(text).startsWith('"\''),text);
  assert.equal(workCsvCell(-2),'"-2"');
});
test('normalization bounded to 1000 rows and does not mutate supplied storage',()=>{
  const raw=Array.from({length:WORKLOG_LIMIT+1},(_,i)=>entry({id:'id-'+i,date:new Date(Date.UTC(2020,0,i+1)).toISOString().slice(0,10)}));
  const clone=JSON.stringify(raw);
  assert.equal(normalizeWorkEntries(raw).length,WORKLOG_LIMIT);assert.equal(JSON.stringify(raw),clone);
  assert.deepEqual(normalizeWorkEntries({}),[]);
});
