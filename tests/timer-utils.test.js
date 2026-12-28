import test from 'node:test';
import assert from 'node:assert/strict';
import { clampNumber, formatTime, getModeFromHash } from '../js/time.js';
import { buildStats } from '../js/statistics.js';
import { getNextPomodoroState } from '../js/pomodoro.js';

assert.equal(formatTime(0), '00:00');
assert.equal(formatTime(65.1), '01:06');
assert.equal(formatTime(3661), '01:01:01');
assert.equal(clampNumber('10', 1, 20), 10);
assert.equal(clampNumber('-5', 1, 20), 1);
assert.equal(getModeFromHash('#pomodoro'), 'pomodoro');
assert.equal(getModeFromHash('#unknown', 'stopwatch'), 'stopwatch');
assert.deepEqual(
  getNextPomodoroState(
    { phase: 'focus', session: 4 },
    { sessionsBeforeLongBreak: 4, longBreakMinutes: 20, shortBreakMinutes: 5, focusSeconds: 1500 }
  ),
  { phase: 'long', session: 4, total: 1200 }
);
assert.deepEqual(
  getNextPomodoroState(
    { phase: 'short', session: 2 },
    { sessionsBeforeLongBreak: 4, longBreakMinutes: 15, shortBreakMinutes: 5, focusSeconds: 1800 }
  ),
  { phase: 'focus', session: 3, total: 1800 }
);
assert.deepEqual(
  buildStats(
    [
      { mode: 'pomodoro', duration: 1500, day: '2026-07-18' },
      { mode: 'interval', duration: 600, day: '2026-07-18' },
      { mode: 'countdown', duration: 300, day: '2026-07-15' }
    ],
    new Date(2026, 6, 18, 12)
  ),
  {
    allSessions: 3,
    todaySessions: 2,
    todayFocus: 1500,
    todayTraining: 600,
    weekSessions: 3,
    weekFocus: 1800,
    byMode: { pomodoro: 1500, interval: 600, countdown: 300 }
  }
);

console.log('timer utils tests passed');

test('history CSV is scoped to the selected day and keeps spreadsheet text inert', async () => {
  const { historyCsv } = await import('../js/statistics.js');
  const h = [{day:'2026-01-02', at:Date.UTC(2026,0,2), mode:'countdown', kind:'work',duration:120,name:'=HYPERLINK("x")',task:{name:'Test', category:'Work'}}, {day:'2026-01-03',at:Date.UTC(2026,0,3),duration:15}];
  const csv = historyCsv(h,'2026-01-02');
  assert.match(csv,/duration_seconds/);
  assert.match(csv, /"120"/);
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(!csv.includes('2026-01-03'));
});

test('text routine parses multi-step names, time and limits',async()=>{
 const {parseStepList,scenarioPlan}=await import('../js/scenarios.js');
 const steps=parseStepList('Focus — 25:00\nBreak - 05:00\nReview — 1:00:30');
 assert.deepEqual(steps.map(s=>s.seconds),[1500,300,3630]);
 assert.equal(scenarioPlan({name:'Demo',steps,from:1,to:2,repeats:2}).length,5);
 assert.throws(()=>parseStepList('Wrong — 0:99'));
 assert.throws(()=>parseStepList('Too late — 25:00:00'));
});
