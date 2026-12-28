import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLocal, createDeadline, editDeadline, normalizeDeadlines, deadlinesIcs, foldIcsLine, remaining, offsetLabel, mount } from '../js/studio-deadlines.js';

function inZone(zone, fn) {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  try { fn(); } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
}

test('round-trips an ordinary local time, rejects gaps and requires explicit DST fold selection', () => inZone('America/New_York', () => {
  const normal = resolveLocal('2026-03-07T12:15');
  assert.equal(normal.kind, 'valid');
  assert.equal(new Date(normal.choices[0].dueAt).toISOString(), '2026-03-07T17:15:00.000Z');
  assert.equal(resolveLocal('2026-03-08T02:30').kind, 'gap');
  const fold = resolveLocal('2026-11-01T01:30');
  assert.equal(fold.kind, 'ambiguous');
  assert.deepEqual(fold.choices.map(({dueAt})=>new Date(dueAt).toISOString()), ['2026-11-01T05:30:00.000Z','2026-11-01T06:30:00.000Z']);
  assert.equal(createDeadline('abc','Meeting','2026-11-01T01:30'),null);
  const chosen=createDeadline('abc','Meeting','2026-11-01T01:30',fold.choices[1].dueAt);
  assert.equal(chosen.offsetMinutes,300);
  assert.equal(chosen.zone,'America/New_York');
  assert.equal(offsetLabel(chosen.offsetMinutes),'UTC−05:00');
}));
test('supports half-hour DST folds, invalid calendar values, and preserves timestamp after zone changes',()=>{
  let original;
  inZone('Australia/Lord_Howe',()=>{
    const choices=resolveLocal('2026-04-05T01:45');
    assert.equal(choices.kind,'ambiguous');
    assert.equal(choices.choices[1].dueAt-choices.choices[0].dueAt,30*60*1000);
    original=createDeadline('test','Original','2026-04-05T01:45',choices.choices[1].dueAt);
  });
  inZone('UTC',()=>{
    for (const date of ['2025-02-29T11:00','2026-02-30T12:00','2026-01-01T24:00','2026-01-01T1:00','2026-01-01T01:60','2026-01-01T01:00Z']) assert.equal(resolveLocal(date).kind,'invalid');
    const renamed=editDeadline({...original,done:true},'Updated',original.local);
    assert.deepEqual(renamed,{...original,title:'Updated',done:true});
    const changed=editDeadline(renamed,'New time','2026-04-05T01:46');
    assert.equal(changed.zone,'UTC'); assert.equal(changed.done,true); assert.notEqual(changed.dueAt,original.dueAt);
  });
});
test('stored records validate consistency, reject malformed fields and cap entries without duplicating IDs',()=>inZone('UTC',()=>{
  const entry=createDeadline('id-1','Title','2026-02-01T12:00');
  const records=[entry,entry,{...entry,id:'bad\r\nATTACK'},{...entry,id:'wrong',dueAt:entry.dueAt+60_000},{...entry,id:'title',title:'\x00bad'},{...entry,id:'zone',zone:'bad\nzone'}];
  assert.deepEqual(normalizeDeadlines(records),[entry]);
  assert.equal(normalizeDeadlines(Array.from({length:300},(_,i)=>({...entry,id:'d'+i}))).length,100);
  assert.equal(createDeadline('id',' '.repeat(5),'2026-02-01T12:00'),null);
  assert.deepEqual(normalizeDeadlines({}),[]);
}));
test('UTC ICS escaping blocks line injection, stable UID, proper CRLF and UTF-8 byte folds',()=>inZone('Europe/Moscow',()=>{
  const a=createDeadline('uid','Тест, точка; \\ и\nBEGIN:VALARM','2026-03-01T12:00');
  const b=createDeadline('uid2','🟩'.repeat(60),'2026-03-01T16:30');
  const ics=deadlinesIcs([a,b],Date.parse('2026-01-01T10:00:00Z'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal(ics.match(/BEGIN:VEVENT/g).length,2);
  assert.ok(ics.includes('UID:uid@time-studio.mil1n.local'));
  assert.ok(ics.includes('DTSTART:20260301T090000Z'));
  assert.ok(ics.includes('DTSTAMP:20260101T100000Z'));
  const unfolded=ics.replace(/\r\n /g,'');
  assert.ok(unfolded.includes('SUMMARY:Тест\\, точка\\; \\\\ и\\nBEGIN:VALARM'));
  assert.ok(!ics.includes('\r\nBEGIN:VALARM'));
  assert.ok(!/(?<!\r)\n/.test(ics));
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line,'utf8') <= 75);
  const arbitrary='SUMMARY:'+'😀'.repeat(80);
  assert.equal(foldIcsLine(arbitrary).replace(/\r\n /g,''),arbitrary);
}));
test('countdown displays days and correct overdue boundary',()=>{
  assert.deepEqual(remaining(86401001,0),{overdue:false,days:1,hours:0,minutes:0,seconds:2});
  assert.deepEqual(remaining(0,1001),{overdue:true,days:0,hours:0,minutes:0,seconds:1});
  assert.equal(remaining(0,0).overdue,false);
});
test('actual mount renders a saved deadline, exports UTC calendar and cleans its interval',()=>inZone('UTC',()=>{
  class Node {
    constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.textContent='';this.value='';this.hidden=false;this.classList={toggle(){}};}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    addEventListener(name,fn){this.handlers[name]=fn;}
    setAttribute(){}
  }
  const formerDocument=globalThis.document, formerSet=globalThis.setInterval, formerClear=globalThis.clearInterval;
  globalThis.document={createElement(tag){return new Node(tag);}};
  let tick,cleared=false,cleanup,file;
  globalThis.setInterval=fn=>{tick=fn;return 77;};globalThis.clearInterval=id=>{assert.equal(id,77);cleared=true;};
  try {
    const saved=createDeadline('stored','Example','2026-12-01T12:00');
    const root=new Node('root');
    mount({root,tr:(ru,en)=>en,load:()=>[saved],save:()=>true,download:(...args)=>{file=args;},onCleanup:fn=>{cleanup=fn;}});
    const flatten=node=>[node,...node.children.flatMap(flatten)];
    let all=flatten(root);
    assert.ok(all.find(node=>node.textContent==='Example'));
    all.find(node=>node.textContent==='Download all ICS').handlers.click();
    assert.equal(file[0],'deadlines.ics');assert.ok(file[1].includes('DTSTART:20261201T120000Z'));
    tick();cleanup();assert.ok(cleared);
  } finally {globalThis.document=formerDocument;globalThis.setInterval=formerSet;globalThis.clearInterval=formerClear;}
}));
test('mount create/edit/done/delete persists only explicit actions, fails closed when storage fails',()=>inZone('UTC',()=>{
  class Node {
    constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.textContent='';this.value='';this.hidden=false;this.classList={toggle(){}};}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    addEventListener(name,fn){this.handlers[name]=fn;}
    setAttribute(){}
    focus(){}
  }
  const formerDocument=globalThis.document, formerSet=globalThis.setInterval, formerClear=globalThis.clearInterval, formerConfirm=globalThis.confirm;
  globalThis.document={createElement(tag){return new Node(tag);}};
  globalThis.setInterval=()=>77;globalThis.clearInterval=()=>{};globalThis.confirm=()=>true;
  let stored=[],calls=0,cleanup,fail=false;
  try {
    const root=new Node('root');
    mount({root,tr:(ru,en)=>en,load:()=>stored,save:(key,records)=>{calls++;assert.equal(key,'deadlines');if(fail)return false;stored=records;return true;},download:()=>{},onCleanup:fn=>{cleanup=fn;}});
    const flatten=node=>[node,...node.children.flatMap(flatten)];
    const all=()=>flatten(root);
    const get=(text)=>all().find(node=>node.tagName==='button'&&node.textContent===text);
    const title=all().find(node=>node.tagName==='input'&&node.type==='text');
    const due=all().find(node=>node.tagName==='input'&&node.type==='datetime-local');
    const submit=()=>all().find(node=>node.tagName==='form').handlers.submit({preventDefault(){}});
    assert.equal(calls,0);
    title.value='First';due.value='2026-02-01T12:00';submit();
    assert.equal(stored.length,1);assert.equal(calls,1);
    const id=stored[0].id;
    get('Edit').handlers.click(); title.value='New title';submit();
    assert.equal(stored[0].title,'New title');assert.equal(stored[0].id,id);
    get('Done').handlers.click();assert.equal(stored[0].done,true);
    fail=true;get('Reopen').handlers.click();assert.equal(stored[0].done,true);
    assert.ok(all().some(node=>node.textContent==='Could not save. Changes were not applied.'));
    fail=false;get('Delete').handlers.click();assert.deepEqual(stored,[]);
    cleanup();
  } finally {globalThis.document=formerDocument;globalThis.setInterval=formerSet;globalThis.clearInterval=formerClear;globalThis.confirm=formerConfirm;}
}));
