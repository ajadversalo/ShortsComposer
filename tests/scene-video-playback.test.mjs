import assert from 'node:assert/strict';
import test from 'node:test';
import { planSceneVideoPlayback } from '../src/lib/sceneVideoPlayback.ts';

test('one MP4 across three scenes advances at natural speed without restarting', () => {
  const playback = planSceneVideoPlayback(
    ['hatton-garden-01.mp4', 'hatton-garden-01.mp4', 'hatton-garden-01.mp4', 'hatton-garden-04.png'],
    [0, 4, 10, 18],
    [4, 6, 8, 3],
    new Map([['hatton-garden-01.mp4', 27]]),
  );
  assert.deepEqual(playback, [
    { sourceStart: 0, sourceDuration: 4, holdLastFrame: false },
    { sourceStart: 4, sourceDuration: 6, holdLastFrame: false },
    { sourceStart: 10, sourceDuration: 8, holdLastFrame: false },
    null,
  ]);
});

test('later narration holds the final frame after the source video ends', () => {
  const playback = planSceneVideoPlayback(
    ['clip.mp4', 'clip.mp4', 'clip.mp4'],
    [0, 4, 10],
    [4, 6, 8],
    new Map([['clip.mp4', 8]]),
  );
  assert.deepEqual(playback, [
    { sourceStart: 0, sourceDuration: 4, holdLastFrame: false },
    { sourceStart: 4, sourceDuration: 6, holdLastFrame: false },
    { sourceStart: 10, sourceDuration: 8, holdLastFrame: true },
  ]);
});

test('a separate later use starts the source video again', () => {
  const playback = planSceneVideoPlayback(
    ['clip.mp4', 'still.png', 'clip.mp4'],
    [0, 5, 9],
    [5, 4, 6],
    new Map([['clip.mp4', 12]]),
  );
  assert.deepEqual(playback, [
    { sourceStart: 0, sourceDuration: 5, holdLastFrame: false },
    null,
    { sourceStart: 0, sourceDuration: 6, holdLastFrame: false },
  ]);
});

test('transition overlap uses matching source frames in adjacent scenes', () => {
  const playback = planSceneVideoPlayback(
    ['clip.mp4', 'clip.mp4', 'still.png'],
    [0, 5, 12],
    [5.8, 7.8, 3],
    new Map([['clip.mp4', 12]]),
  );
  assert.deepEqual(playback, [
    { sourceStart: 0, sourceDuration: 5.8, holdLastFrame: false },
    { sourceStart: 5, sourceDuration: 7.8, holdLastFrame: false },
    null,
  ]);
});
