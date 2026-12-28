import test from 'node:test';
import assert from 'node:assert/strict';
import { serializeStudioBackup, parseStudioBackup } from '../js/studio.js';

test('Studio backup exports only its four known sections, round trip empty', () => {
  const data = parseStudioBackup(serializeStudioBackup({}));
  assert.deepEqual(data,{worklog:[], 'day-planner':[], 'time-budget':[],deadlines:[]});
  assert.throws(()=>serializeStudioBackup({history:[]}));
  assert.throws(()=>parseStudioBackup('{"version":3,"settings":{}}'));
});
test('Studio backup refuses malformed records, unknown fields and oversized inputs', () => {
  const raw=JSON.parse(serializeStudioBackup({}));
  raw.data['time-budget']=[{scope:'all',name:'',minutes:100}];
  const checked=parseStudioBackup(JSON.stringify(raw));
  assert.equal(checked['time-budget'][0].minutes,100);
  raw.data['time-budget'][0].private='secret';
  assert.throws(()=>parseStudioBackup(JSON.stringify(raw)));
  raw.data['time-budget']=[{scope:'bad',name:'',minutes:10}];
  assert.throws(()=>parseStudioBackup(JSON.stringify(raw)));
  assert.throws(()=>parseStudioBackup('x'.repeat(2_000_001)));
});
