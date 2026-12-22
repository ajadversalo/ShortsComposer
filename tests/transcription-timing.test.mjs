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
