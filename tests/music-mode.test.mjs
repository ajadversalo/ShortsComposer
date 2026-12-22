import assert from 'node:assert/strict';
import test from 'node:test';
import { exportMappings, parseMappings } from '../src/lib/jsonUtils.ts';

test('manual durations survive scene JSON export and import', () => {
  const scenes = [
    { image: 'first.jpg', startPhrase: '', duration: 4.5 },
    { image: 'second.jpg', startPhrase: '', duration: 3 },
  ];
  const json = exportMappings(scenes);
  assert.deepEqual(JSON.parse(json), [
    { image: 'first.jpg', startPhrase: '', duration: 4.5 },
    { image: 'second.jpg', startPhrase: '' },
  ]);
  assert.deepEqual(parseMappings(JSON.parse(json)).map(scene => scene.duration ?? 3), [4.5, 3]);
});

test('invalid manual durations are rejected', () => {
  assert.throws(() => parseMappings([{ image: 'first.jpg', startPhrase: '', duration: 0 }]));
});
