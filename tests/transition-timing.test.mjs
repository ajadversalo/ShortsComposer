import assert from 'node:assert/strict';
import test from 'node:test';
import { transitionDurationsForScenes } from '../src/lib/transitionTiming.ts';

test('short narration scenes shorten both neighboring transitions', () => {
  const durations = [2.32, 0.88, 0.28, 3.16];
  const transitions = transitionDurationsForScenes(durations, true);
  assert.deepEqual(transitions.map(duration => Number(duration.toFixed(3))), [0, 0.352, 0.112, 0.112]);
  for (let index = 0; index < durations.length; index++) {
    assert.ok(transitions[index] + (transitions[index + 1] ?? 0) < durations[index]);
  }
});

test('long scenes retain standard transitions and cuts have no overlap', () => {
  assert.deepEqual(transitionDurationsForScenes([3, 4, 5], true), [0, 0.8, 0.8]);
  assert.deepEqual(transitionDurationsForScenes([3, 0.28, 5], false), [0, 0, 0]);
});
