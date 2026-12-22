import assert from 'node:assert/strict';
import test from 'node:test';
import { createTimingJson } from '../src/lib/transcriptionTiming.ts';

test('aligns Filipino scene openings despite Whisper spelling and split words', () => {
  const cues = [
    [0, 'Lunes palang, pero dalawang da ang piso ng lang ang laman ng wallet nitrixi.'],
    [4.5, 'Biharnas pang susunud nasahod.'],
    [6.8, 'Binok sa nya ang food delivery app dahil sobrang pagod na siya para magluto.'],
    [11.2, 'Nakitan niya ang paburito ng chicken meal.'],
    [16.3, 'Napatingin siya sa wallet niya.'],
    [18, 'Tapos sa lalagyan ng biga sa kusina.'],
    [20.3, 'Ma isang kilong biga sa panaman.'],
    [22, 'At dalawang itlog sa Rev.'],
    [23.8, 'Dahan dahan ng isin na ra ang app.'],
    [26.2, 'Naginit sa nang mantika.'],
    [27.7, 'Nag prito ng itlog at nagsahing.'],
    [30.2, 'Habang ko makaing mag isa sa tahimik na kuarto.'],
  ].map(([start, text]) => ({ start, end: start + 1, text }));
  const phrases = [
    'Lunes pa lang pero ₱200 na lang ang laman ng wallet ni Trixie.',
    'Biyernes pa ang susunod na sahod.',
    'Binuksan niya ang food delivery app dahil sobrang pagod na siya para magluto.',
    'Napatingin siya sa wallet niya, tapos sa lalagyan ng bigas sa kusina.',
    'May isang kilong bigas pa naman, at dalawang itlog sa ref.',
    'Dahan-dahan niyang isinara ang app.',
    'Nag-init siya ng mantika, nagprito ng itlog, at nagsaing.',
    'Habang kumakain mag-isa sa tahimik na kwarto, naisip niya.',
  ];
  const scenes = phrases.map((startPhrase, index) => ({ image: `piso_0${index + 1}.jpeg`, startPhrase }));
  assert.deepEqual(createTimingJson(scenes, cues, 45).map(scene => scene.start), [0, 4.5, 6.8, 16.3, 20.3, 23.8, 26.2, 30.2]);
});

test('uses spoken word starts within a segment and avoids an earlier generic opening', () => {
  const segments = [
    { start: 27.66, end: 29.58, text: 'Minsan, kulang pa.', words: [
      { start: 27.66, end: 28.52, word: 'Minsan,' },
      { start: 28.98, end: 29.34, word: 'kulang' },
      { start: 29.34, end: 29.58, word: 'pa.' },
    ] },
    { start: 30.12, end: 34.9, text: 'Hanggang mapansin ng hindi na siya ang hindi hintainila, kundi ang perang ipinapadalanya.', words: [
      { start: 30.12, end: 30.36, word: 'Hanggang' },
      { start: 30.36, end: 30.82, word: 'mapansin' },
      { start: 30.82, end: 30.98, word: 'ng' },
      { start: 30.98, end: 31.38, word: 'hindi' },
      { start: 31.38, end: 31.64, word: 'na' },
      { start: 31.64, end: 31.88, word: 'siya' },
      { start: 31.88, end: 32.02, word: 'ang' },
      { start: 32.02, end: 32.24, word: 'hindi' },
      { start: 32.24, end: 32.82, word: 'hintainila,' },
      { start: 33.14, end: 33.46, word: 'kundi' },
      { start: 33.46, end: 33.6, word: 'ang' },
      { start: 33.6, end: 34.06, word: 'perang' },
      { start: 34.06, end: 34.9, word: 'ipinapadalanya.' },
    ] },
    { start: 35.38, end: 39.52, text: 'Ang tulong na nagsimula sa pagmamahal naging obligasyun na sa matanang iba.', words: [
      { start: 35.38, end: 35.5, word: 'Ang' },
      { start: 35.5, end: 35.96, word: 'tulong' },
      { start: 35.96, end: 36.06, word: 'na' },
      { start: 36.06, end: 36.52, word: 'nagsimula' },
      { start: 36.52, end: 36.74, word: 'sa' },
      { start: 36.74, end: 37.42, word: 'pagmamahal' },
    ] },
  ];
  const scenes = [
    'Minsan, “Kulang pa.”',
    'Hanggang mapansin niyang hindi na siya ang hinihintay nila—',
    'kundi ang perang ipinapadala niya.',
    'Ang tulong na nagsimula sa pagmamahal, naging obligasyon na sa mata ng iba.',
  ].map((startPhrase, index) => ({ image: `remit_${index + 8}.jpeg`, startPhrase }));
  // The first scene of a project starts at zero; the later openings must use
  // the word times rather than the enclosing segment's start.
  assert.deepEqual(createTimingJson(scenes, segments, 40).map(scene => scene.start), [0, 30.12, 33.14, 35.38]);
});
