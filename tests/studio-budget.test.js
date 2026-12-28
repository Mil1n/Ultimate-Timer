import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetProgress, deleteGoal, goalKey, goalSuggestions, normalizeBudgets, saveGoal, validateGoal, weekRange, MAX_GOALS } from '../js/studio-budget.js';
const goal=(scope,name,minutes)=>({scope,name,minutes});
const task=(name='Code',category='Work')=>({name,category});
const item=(day,duration,mode='countdown',kind='',value=task())=>({day,duration,mode,kind,task:value,at:0});

test('local Monday-Sunday week ranges cross year, previous week is complete',()=>{
  const now=new Date(2026,11,30,23,59);
  assert.deepEqual(weekRange(now),{start:'2026-12-28',end:'2027-01-03',through:'2026-12-30'});
  assert.deepEqual(weekRange(now,-1),{start:'2026-12-21',end:'2026-12-27',through:'2026-12-27'});
  assert.deepEqual(weekRange(new Date(2027,0,3,1)),{start:'2026-12-28',end:'2027-01-03',through:'2027-01-03'});
  assert.deepEqual(weekRange(new Date(2027,0,4,0)),{start:'2027-01-04',end:'2027-01-10',through:'2027-01-04'});
});

test('stored completion date is authoritative; focus, exact task and exact category are calculated independently',()=>{
  const now=new Date(2026,11,30,12);
  const items=[
    item('2026-12-28',60,'countdown','',task('Code','Work')),
    item('2026-12-28',120,'multi','',task('Code','Work')),
    item('2026-12-29',180,'pomodoro','focus',task('Code','Personal')),
    item('2026-12-29',240,'pomodoro','focus',task('code','Work')),
    item('2026-12-30',300,'countdown','',null),
    item('2026-12-28',1000,'pomodoro','short'),item('2026-12-29',1000,'pomodoro','long'),
    item('2026-12-30',1000,'stopwatch'),item('2026-12-30',1000,'interval'),
    item('2026-12-31',1000),item('2026-12-27',1000),item('2026-12-30',Infinity),
    item('2026-12-30',-20),item('2026-12-30','30'),item('2026-12-29x',1000),null,
  ];
  const goals=[goal('all','',10),goal('task','Code',10),goal('category','Work',10),goal('task','code',1)];
  const result=budgetProgress(goals,items,now);
  assert.deepEqual(result.goals.map(x=>x.completed),[900,360,420,240]);
  assert.deepEqual(result.goals.map(x=>x.remaining),[0,240,180,0]);
  assert.deepEqual(result.goals.map(x=>x.overage),[300,0,0,180]);
  assert.deepEqual(result.goals.map(x=>x.percent),[150,60,70,400]);
  assert.equal(Object.hasOwn(result,'total'),false);
  assert.equal(budgetProgress(goals,items,now,-1).goals[0].completed,1000);
  assert.equal(items[0].at,0); // date from the stored day, not the timestamp.
});

test('goal validation, duplicate prevention, editing and deletion are isolated and nonmutating',()=>{
  const first=goal('task','Code',300),all=goal('all','',600),other=goal('category','Work',400);
  const raw=[first,all];
  assert.deepEqual(validateGoal(goal('all','ignored',10)),goal('all','',10));
  for (const bad of [goal('bad','x',1),goal('task','',1),goal('category','x'.repeat(41),1),goal('task','x',0),goal('task','x',1.5),goal('task','x',10081),goal('task','x','10')]) assert.equal(validateGoal(bad),null);
  assert.equal(saveGoal(raw,goal('task','Code',100)).code,'duplicate');
  assert.equal(saveGoal(raw,other,goalKey(first)).ok,true);
  assert.deepEqual(saveGoal(raw,other,goalKey(first)).goals,[other,all]);
  assert.deepEqual(deleteGoal(raw,goalKey(all)),[first]);
  assert.deepEqual(raw,[first,all]);
  assert.equal(saveGoal(raw,other,'missing').code,'missing');
  assert.equal(saveGoal(raw,all,goalKey(first)).code,'duplicate');
});

test('normalization filters malformed entries, preserves case-sensitive exact names, and caps goals',()=>{
  const many=Array.from({length:MAX_GOALS+2},(_,i)=>goal('task','Task '+i,1));
  assert.equal(normalizeBudgets([null,goal('task','',5),goal('task','X',1),goal('task','X',2),goal('task','x',2)]).length,2);
  assert.equal(normalizeBudgets(many).length,MAX_GOALS);
  assert.equal(saveGoal(many,goal('category','new',1)).code,'limit');
});

test('suggestions include historical task/category names, preserve case and do not invent categories',()=>{
  const tasks=[task('Code','Work'),task('Study','')],history=[item('2026-12-28',1,'countdown','',task('Old project','Legacy')),item('2026-12-28',1,'countdown','',task('code','Work')),null];
  assert.deepEqual(new Set(goalSuggestions(tasks,history,'task')),new Set(['Code','Study','Old project','code']));
  assert.deepEqual(new Set(goalSuggestions(tasks,history,'category')),new Set(['Work','Legacy']));
  assert.deepEqual(goalSuggestions(tasks,history,'all'),[]);
});

test('week calculations around DST use local calendar days, not 24-hour increments',()=>{
  const spring=new Date(2026,2,29,23,45);
  assert.deepEqual(weekRange(spring),{start:'2026-03-23',end:'2026-03-29',through:'2026-03-29'});
  const next=budgetProgress([goal('all','',1)],[item('2026-03-29',30),item('2026-03-30',30)],new Date(2026,2,30,0,10));
  assert.equal(next.goals[0].completed,30);
});
