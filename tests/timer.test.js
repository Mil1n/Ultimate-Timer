import test from 'node:test';
import assert from 'node:assert/strict';
import {
  current,
  makeTimer,
  pause,
  start,
  advance,
  phase,
  addTime,
  finishStopwatch,
  reset
} from '../js/timer.js';
import { recordLap, splitTime } from '../js/stopwatch.js';
import { dayKey, shiftDay } from '../js/time.js';
import { analytics, buildStats, records } from '../js/statistics.js';
import { initialState, parseBackup, serialize } from '../js/storage.js';
import { scenarioPlan, examples, encodeScenario, decodeScenario } from '../js/scenarios.js';

const restore = (state) => parseBackup(JSON.parse(serialize(state)));
const at = new Date(2026, 2, 8, 0, 0, 2).getTime();

test('parallel countdowns keep independent anchors through pause, adjustment and reload', () => {
  const state = initialState();
  const a = state.timers.countdown;
  const b = (state.timers['multi-b'] = makeTimer('multi', { name: 'Tea', seconds: 9 }, 'multi-b'));
  start(a, at);
  start(b, at + 500);
  pause(a, at + 1250);
  addTime(a, 30);
  const timers = restore(state).timers;
  assert.equal(current(timers.countdown, at + 6500), 1528.75);
  assert.equal(current(timers['multi-b'], at + 6500), 3);
  assert.equal(advance(timers['multi-b'], at + 10000)[0].entry.at, at + 9500);
  assert.equal(advance(timers['multi-b'], at + 20000).length, 0);
  reset(a);
  assert.equal(current(a, at + 10000), 1500);
});

test('Pomodoro excludes breaks, retains task metadata and counts exact deadlines', () => {
  const timer = makeTimer('pomodoro', {
    focusSeconds: 10,
    shortBreakMinutes: 1,
    longBreakMinutes: 2,
    sessionsBeforeLongBreak: 2,
    auto: true
  });
  start(timer, at, { name: 'Read', category: 'Study' });
  const events = advance(timer, at + 81000);
  assert.deepEqual(
    events.map((e) => e.finished.kind),
    ['focus', 'short', 'focus']
  );
  assert.equal(phase(timer).kind, 'long');
  assert.equal(current(timer, at + 81000), 119);
  const history = events.flatMap((e) => e.entry || []);
  assert.equal(buildStats(history, new Date(at)).todayFocus, 20);
  assert.equal(analytics(history, 'month', new Date(at + 81000)).categories.get('Study'), 20);
  assert.equal(advance(timer, at + 200000).length, 1);
  assert.equal(phase(timer).round, 1);
});

test('manual phase changes wait for a new start', () => {
  const timer = makeTimer('pomodoro');
  start(timer, at);
  assert.equal(advance(timer, at + 8000000).length, 1);
  assert.equal(timer.status, 'paused');
  assert.equal(phase(timer).kind, 'short');
  assert.equal(current(timer, at + 9000000), 300);
});

test('restoring intervals crosses warmup, several phases and cooldown once', () => {
  const state = initialState();
  const timer = (state.timers.interval = makeTimer('interval', {
    warmup: 3,
    work: 5,
    rest: 2,
    rounds: 2,
    cooldown: 4,
    auto: true
  }));
  start(timer, at);
  advance(timer, at + 4500);
  const resumed = restore(state).timers.interval;
  assert.equal(current(resumed, at + 5500), 2.5);
  assert.deepEqual(
    advance(resumed, at + 12000).map((e) => e.finished.kind),
    ['work', 'rest']
  );
  assert.equal(phase(resumed).round, 2);
  assert.equal(current(resumed, at + 12000), 3);
  const done = advance(resumed, at + 25000).at(-1);
  assert.equal(done.entry.duration, 10);
  assert.equal(done.at, at + 21000);
  assert.equal(advance(resumed, at + 26000).length, 0);
});

test('stopwatch saves cumulative and split times and cannot be finished twice', () => {
  const state = initialState();
  const timer = state.timers.stopwatch;
  start(timer, at);
  recordLap(timer, current(timer, at + 2350));
  pause(timer, at + 3123);
  const resumed = restore(state).timers.stopwatch;
  start(resumed, at + 5000);
  assert.equal(splitTime(resumed.laps[0]), '00:02.35');
  assert.equal(finishStopwatch(resumed, at + 7000).duration, 5.123);
  assert.equal(finishStopwatch(resumed, at + 7100), undefined);
});

test('a shared routine repeats only the selected steps, even when resuming late', () => {
  const example = examples(false)[1];
  const decoded = decodeScenario(encodeScenario({ ...example, private: 'ignored' }));
  assert.deepEqual(decoded, example);
  const plan = scenarioPlan(decoded);
  assert.equal(plan.length, 18);
  assert.equal(plan.filter((s) => s.name === 'Работа').length, 8);
  const timer = makeTimer('scenario', decoded);
  start(timer, at);
  const events = advance(timer, at + 1080000);
  assert.equal(events.at(-1).entry.duration, 1080);
  assert.equal(events.filter((e) => e.entry).length, 1);
  assert.equal(timer.status, 'done');
});

test('reject invalid links, out-of-bounds blocks, CSS injection and corrupt imports', () => {
  const draft = examples(false)[0];
  assert.throws(() => decodeScenario('not a link'));
  assert.throws(() => encodeScenario({ ...draft, to: 6 }));
  assert.throws(() => encodeScenario({ ...draft, repeats: 900 }));
  draft.steps[0].color = 'red;background:url()';
  assert.throws(() => encodeScenario(draft));
  const state = initialState();
  state.timers.pomodoro.index = 3000;
  assert.throws(() => restore(state));
  assert.throws(() => parseBackup({ settings: {} }));
});

test('legacy backup retains a paused interval, old presets and separates Pomodoro breaks', () => {
  const state = parseBackup({
    version: 2,
    settings: {
      mode: 'interval',
      theme: 'light',
      customPresets: [{ name: 'Яйцо', seconds: 300 }],
      history: [
        {
          label: 'Pomodoro: Короткий перерыв',
          mode: 'pomodoro',
          duration: 300,
          at: '08.03.2026, 00:00:02',
          day: '2026-03-07'
        }
      ]
    },
    runtime: {
      mode: 'interval',
      intervalState: { phase: 'rest', round: 2, phaseRemaining: 7 },
      savedAt: at,
      running: false
    }
  });
  const timer = state.timers.interval;
  assert.equal(timer.index, 3);
  assert.equal(timer.value, 7);
  assert.equal(restore(state).presets[0].seconds, 300);
  assert.equal(state.history[0].day, '2026-03-08');
  assert.equal(buildStats(state.history, new Date(at)).todayFocus, 0);
});

test('statistics respect local midnight, streaks and a rolling week across time changes', () => {
  const now = new Date(at);
  const history = [0, -1, -2, -6, -7].map((offset) => ({
    mode: 'countdown',
    day: dayKey(shiftDay(now, offset)),
    duration: 60,
    task: { name: 'A', category: 'B' }
  }));
  assert.equal(dayKey(now), '2026-03-08');
  assert.equal(buildStats(history, now).weekSessions, 4);
  const result = analytics(history, 'week', now);
  assert.equal(result.tasks.get('A'), 240);
  assert.equal(result.average, 60);
  assert.equal(records(history, now).streak, 3);
  assert.equal(records(history, shiftDay(now, 2)).streak, 0);
  assert.equal(records(history, shiftDay(now, 2)).best, 3);
  assert.equal(analytics(history, 'year', now).buckets.length, 12);
});
