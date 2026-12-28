import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reportPeriods,summarizeHistory,compareHistory,makeReport,reportCsv,reportText,csvCell} from '../js/studio-reports.js';
const entry=(day,mode,duration,kind=mode,task=null)=>({day,mode,duration,kind,task,at:new Date(day+'T12:00:00').getTime()});
const sample=[
  entry('2026-12-28','countdown',900,'countdown',{name:'Study',category:'Course'}),
  entry('2026-12-29','pomodoro',1500,'focus',{name:'Study',category:'Course'}),
  entry('2026-12-29','pomodoro',300,'short',{name:'Study',category:'Course'}),
  entry('2026-12-30','pomodoro',900,'long'),
  entry('2026-12-30','interval',320,'cooldown',{name:'Training',category:'Health'}),
  entry('2026-12-30','stopwatch',75.5),
  entry('2026-12-31','scenario',60,'rest',{name:'Study',category:'Other'}),
  entry('2027-01-01','multi',800,'multi'),
  entry('2026-12-27','countdown',100),
  entry('2027-01-04','countdown',999),
  entry('2026-12-31','countdown',-100),
];
test('calendar week crosses year and prior week has exact local dates',()=>{
  assert.deepEqual(reportPeriods('week','2027-01-01','2027-01-10'),{
    from:'2026-12-28',to:'2027-01-03',previousFrom:'2026-12-21',previousTo:'2026-12-27',partial:false,days:7,previousDays:7});
});
test('calendar month leap year and partial comparison',()=>{
  const leap=reportPeriods('month','2024-02-15','2024-03-10');
  assert.equal(leap.to,'2024-02-29');assert.equal(leap.days,29);
  assert.equal(leap.previousFrom,'2024-01-01');assert.equal(leap.previousTo,'2024-01-31');
  const current=reportPeriods('month','2026-12-28','2026-12-28');
  assert.equal(current.to,'2026-12-28');assert.equal(current.previousTo,'2026-11-28');assert.equal(current.partial,true);
  const clipped=reportPeriods('month','2026-03-30','2026-03-30');assert.equal(clipped.previousTo,'2026-02-28');assert.notEqual(clipped.days,clipped.previousDays);
  assert.throws(()=>reportPeriods('week','2026-02-30','2027-01-01'));
  assert.throws(()=>reportPeriods('week','2027-02-01','2027-01-01'));
});
test('completed entries only, exclude Pomodoro short and long breaks, recorded training work',()=>{
  const r=summarizeHistory(sample,'2026-12-28','2027-01-03');
  assert.equal(r.count,6);assert.equal(r.breakCount,2);assert.equal(r.invalid,1);
  assert.equal(r.focus,3200);assert.equal(r.training,320);assert.equal(r.stopwatch,75.5);assert.equal(r.scenario,60);
  assert.equal(r.seconds,3655.5);assert.equal(r.activeDays,5);
  assert.equal(r.categories.find(x=>x.name==='Course').seconds,2400);
  assert.equal(r.tasks.filter(x=>x.name==='Study').length,2);
  assert.equal(r.tasks.find(x=>!x.name).seconds,875.5);
});
test('zero or empty previous period avoids false percentage',()=>{
  assert.equal(compareHistory({seconds:100,count:1},{seconds:0,count:1}),null);
  assert.equal(compareHistory({seconds:100,count:1},{seconds:0,count:0}),null);
  assert.deepEqual(compareHistory({seconds:150,count:3},{seconds:100,count:2}),{seconds:50,percent:50,count:1});
});
test('manual work totals are separate; pay known subset only, no row notes or rate',()=>{
  const raw=[
    {id:'w1',date:'2026-12-28',start:'08:00',end:'18:00',overnight:false,breakMinutes:60,regularMinutes:480,rate:450,multiplier:1.5,note:'SECRET NOTE'},
    {id:'w2',date:'2026-12-29',start:'08:00',end:'10:00',overnight:false,breakMinutes:0,regularMinutes:120,rate:null,multiplier:1.5,note:'OTHER PRIVATE'},
  ];
  const report=makeReport(sample,raw,'week','2026-12-29','2027-01-10');
  assert.equal(report.current.seconds,3655.5);
  assert.equal(report.manual.entries,2);
  assert.equal(report.manual.minutes,660);assert.equal(report.manual.regularMinutes,600);
  assert.equal(report.manual.overtimeMinutes,60);assert.equal(report.manual.estimatedPay,4275);
  assert.equal(report.manual.unknownPayCount,1);
  for(const text of [JSON.stringify(report.manual),reportCsv(report),reportText(report)]){
    assert.ok(!text.includes('SECRET NOTE')&&!text.includes('OTHER PRIVATE')&&!text.includes('"rate"'));
  }
  assert.ok(reportText(report,'en').includes('No combined time total'));
  assert.ok(reportCsv(report,'en').includes('Manual work log (separate)'));
  assert.ok(reportText(report).includes('Ручной журнал работы (отдельно)'));
});
test('CSV escapes formula-leading labels, quotes, control prefixes, and Unicode variants',()=>{
  for(const label of ['=HYPERLINK("x")',' +SUM(1)','\tordinary','\u200B=1','＠test','-test']){
    assert.ok(csvCell(label).startsWith('"\''),label);
  }
  assert.equal(csvCell('A "quote"'),'"A ""quote"""');
  assert.equal(csvCell(-12),'"-12"');
  const history=[entry('2026-12-28','countdown',60,'countdown',{name:'=1+1',category:'@x'})];
  const csv=reportCsv(makeReport(history,[],'week','2026-12-28','2027-01-10'));
  assert.match(csv,/"'=1\+1 · @x"/);assert.match(csv,/"'@x"/);
});
