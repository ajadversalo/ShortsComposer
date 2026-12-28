export type TranscriptWord = { start: number; end: number; word: string };
export type TranscriptSegment = { start: number; end: number; text: string; words?: TranscriptWord[] };

function normalize(value: string): string {
  return value.toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function editDistance(left: string, right: string): number {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    let diagonal = row[0]; row[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const above = row[j];
      row[j] = left[i - 1] === right[j - 1] ? diagonal : Math.min(diagonal + 1, row[j] + 1, row[j - 1] + 1);
      diagonal = above;
    }
  }
  return row[right.length];
}

function wordsMatch(left: string, right: string): boolean {
  if (left === right || left.length >= 4 && (right.includes(left) || right.length >= 4 && left.includes(right))) return true;
  const longer = Math.max(left.length, right.length);
  return longer >= 5 && editDistance(left, right) <= Math.max(1, Math.floor(longer * 0.3));
}

function openingWordsMatch(left: string, right: string): boolean {
  if (wordsMatch(left, right)) return true;
  if (left.length >= 3 && (right.startsWith(left) || right.endsWith(left) && right.length - left.length <= 2)) return true;
  if (left.length >= 3 && right.length >= 2 && editDistance(left, right) === 1) return true;
  if (left.length >= 7 && right.length >= 5 && left.slice(0, 2) === right.slice(0, 2) && editDistance(left, right) <= 3) return true;
  return left.length >= 4 && right.length >= 3 && left.slice(0, 2) === right.slice(0, 2) && editDistance(left, right) <= 2;
}

function fuzzyStart(segments: TranscriptSegment[], phrase: string, after: number): number | null {
  // Keep short opening words such as "The" and "It": they mark the real
  // beginning of a scene, even when a longer word follows immediately.
  const phraseWords = normalize(phrase).split(' ').filter(Boolean).slice(0, 6);
  if (!phraseWords.length) return null;
  const timedWords = segments.flatMap(segment => segment.words ?? []).flatMap(word =>
    normalize(word.word).split(' ').filter(Boolean).map(text => ({ text, start: word.start, end: word.end })),
  );
  if (timedWords.length) {
    let best: { start: number; score: number } | undefined;
    for (let index = 0; index < timedWords.length; index++) {
      if (timedWords[index].start <= after + 0.01) continue;
      const window = timedWords.slice(index, index + 16).map(word => word.text);
      if (!openingWordsMatch(phraseWords[0], window[0] ?? '')) continue;
      // A common word such as "ang" may appear shortly before the actual
      // phrase. Its next opening word must be nearby, not a sentence later.
      if (phraseWords.length > 1 && !timedWords.slice(index + 1, index + 4).some(candidate =>
        candidate.start - timedWords[index].end <= 0.75 && openingWordsMatch(phraseWords[1], candidate.text)
      )) continue;
      let cursor = 0;
      let ordered = 1;
      cursor = 1;
      for (const word of phraseWords.slice(1)) {
        const found = window.findIndex((candidate, wordIndex) => wordIndex >= cursor && wordsMatch(word, candidate));
        if (found >= 0) { ordered++; cursor = found + 1; }
      }
      const opening = phraseWords.slice(1, Math.min(3, phraseWords.length));
      const openingScore = (1 + opening.filter((word, phraseIndex) => window.slice(1, 8).some(candidate => openingWordsMatch(word, candidate))).length) / (opening.length + 1);
      const score = openingScore * 0.55 + (ordered / phraseWords.length) * 0.45;
      if (!best || score > best.score) best = { start: timedWords[index].start, score };
    }
    return best && best.score >= 0.55 ? best.start : null;
  }
  let best: { start: number; score: number } | undefined;
  for (let index = 0; index < segments.length; index++) {
    if (segments[index].start <= after + 0.01) continue;
    const current = normalize(segments[index].text).split(' ');
    const next = normalize(segments[index + 1]?.text ?? '').split(' ');
    const overlap = (words: string[]) => phraseWords.filter(word => words.some(candidate => wordsMatch(word, candidate))).length / phraseWords.length;
    const opening = phraseWords.slice(0, 3);
    const openingScore = opening.filter(word => current.slice(0, 7).some(candidate => openingWordsMatch(word, candidate))).length / opening.length;
    const score = openingScore * 0.4 + overlap(current) * 0.45 + overlap([...current, ...next]) * 0.15;
    if (!best || score > best.score) best = { start: segments[index].start, score };
  }
  return best && best.score >= 0.3 ? best.start : null;
}

export function createTimingJson(scenes: { image: string; startPhrase: string }[], segments: TranscriptSegment[], duration: number) {
  const starts: (number | null)[] = [];
  scenes.forEach((scene, index) => {
    if (index === 0) { starts.push(0); return; }
    if (index === scenes.length - 1 && !scene.startPhrase.trim()) { starts.push(duration); return; }
    const previous = starts[index - 1];
    const matchedStart = previous === null ? null : fuzzyStart(segments, scene.startPhrase, previous);
    // A final visual may have no spoken cue even if its scene row contains
    // descriptive text. Keep it after the narration instead of failing the
    // whole transcription because that text was never spoken.
    starts.push(index === scenes.length - 1 && matchedStart === null ? duration : matchedStart);
  });
  return scenes.map((scene, index) => ({ image: scene.image, start: starts[index], end: index + 1 < starts.length ? starts[index + 1] : duration, startPhrase: scene.startPhrase, matched: starts[index] !== null }));
}
