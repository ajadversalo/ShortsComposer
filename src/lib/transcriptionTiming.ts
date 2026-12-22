export type TranscriptSegment = { start: number; end: number; text: string };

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
  if (left === right || left.length >= 4 && (right.includes(left) || left.includes(right))) return true;
  const longer = Math.max(left.length, right.length);
  return longer >= 5 && editDistance(left, right) <= Math.max(1, Math.floor(longer * 0.3));
}

function openingWordsMatch(left: string, right: string): boolean {
  if (wordsMatch(left, right)) return true;
  if (left.length >= 3 && right.includes(left)) return true;
  return left.length >= 3 && right.length >= 2 && editDistance(left, right) === 1;
}

function fuzzyStart(segments: TranscriptSegment[], phrase: string, after: number): number | null {
  const phraseWords = normalize(phrase).split(' ').filter(word => word.length > 2 || /\d/.test(word)).slice(0, 6);
  if (!phraseWords.length) return null;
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
    const previous = starts[index - 1];
    starts.push(previous === null ? null : fuzzyStart(segments, scene.startPhrase, previous));
  });
  return scenes.map((scene, index) => ({ image: scene.image, start: starts[index], end: index + 1 < starts.length ? starts[index + 1] : duration, startPhrase: scene.startPhrase, matched: starts[index] !== null }));
}
