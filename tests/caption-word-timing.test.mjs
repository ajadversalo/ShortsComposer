import assert from 'node:assert/strict';
import test from 'node:test';
import { currentWordEvents } from '../src/lib/captionWordTiming.ts';

test('shows only the spoken word and leaves pauses blank', () => {
  const words = [
    { start: 1.2, end: 1.4, word: 'At' },
    { start: 1.5, end: 1.8, word: 'number' },
    { start: 2.2, end: 2.4, word: '5' },
    { start: 2.7, end: 3.1, word: 'Cannes.' },
  ];
  const events = currentWordEvents('At number 5, Cannes.', 1, 3.5, words);
  assert.deepEqual(events.map(event => event.text), ['At', 'number', '5,', 'Cannes.']);
  assert.equal(events[0].start, 1.04);
  assert.equal(events[0].end, 1.34);
  assert.equal(events[1].start, 1.34);
  assert.equal(events[1].end, 1.8);
  assert.equal(events[2].end, 2.4);
  assert.equal(events[3].end, 3.1);
  assert.ok(events.every((event, index) => index === 0 || events[index - 1].end <= event.start));
});

test('does not show words from a neighboring caption', () => {
  const words = [
    { start: 4, end: 4.2, word: 'before' },
    { start: 5, end: 5.3, word: 'valued' },
    { start: 6, end: 6.2, word: 'after' },
  ];
  assert.deepEqual(currentWordEvents('valued', 4.5, 5.8, words), [
    { start: 4.84, end: 5.3, text: 'valued' },
  ]);
});

test('keeps zero-duration openings and matches spoken numbers and close names', () => {
  const words = [
    { start: 3.78, end: 3.78, word: 'At' },
    { start: 3.78, end: 3.98, word: 'number' },
    { start: 4, end: 4.3, word: 'one' },
    { start: 4.6, end: 5, word: 'Gardener' },
  ];
  const events = currentWordEvents('At number 1, Gardner', 3.78, 5.2, words);
  assert.deepEqual(events.map(event => event.text), ['At', 'number', '1,', 'Gardner']);
  assert.equal(events[0].end, 3.86);
  assert.equal(events[1].start, 3.86);
  assert.ok(events.every((event, index) => index === 0 || events[index - 1].end <= event.start));
});
