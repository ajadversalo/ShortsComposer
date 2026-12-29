export type TimedCaptionWord = { start: number; end: number; word: string };
export type MatchedCaptionWord = { start: number; end: number; text: string; tokenIndex: number };

function normalize(text: string): string {
  return text.toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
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
  const numbers: Record<string, string> = { '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten' };
  const a = numbers[left] ?? left;
  const b = numbers[right] ?? right;
  return a === b || Math.max(a.length, b.length) >= 5 && editDistance(a, b) <= 1;
}

export function matchCaptionWords(text: string, start: number, end: number, timedWords: TimedCaptionWord[]) {
  const tokens = text.split(/(\s+|\\N)/);
  const wordIndexes = tokens.flatMap((token, index) => token && !/^(\s+|\\N)$/.test(token) ? [index] : []);
  const words = timedWords.filter(word => Number.isFinite(word.start) && Number.isFinite(word.end) && word.end >= word.start && word.end >= start && word.start < end);
  let cursor = 0;
  const matched: MatchedCaptionWord[] = [];
  for (const tokenIndex of wordIndexes) {
    const captionWord = normalize(tokens[tokenIndex]);
    const match = words.findIndex((word, position) => position >= cursor && position < cursor + 5 && wordsMatch(normalize(word.word), captionWord));
    if (match < 0) continue;
    cursor = match + 1;
    matched.push({ start: Math.max(start, words[match].start - 0.16), end: Math.min(end, words[match].end), text: tokens[tokenIndex], tokenIndex });
  }
  return { tokens, matched };
}

export function currentWordEvents(text: string, start: number, end: number, timedWords: TimedCaptionWord[]) {
  const { matched } = matchCaptionWords(text, start, end, timedWords);
  const events: { start: number; end: number; text: string }[] = [];
  for (const [index, word] of matched.entries()) {
    const wordStart = Math.max(word.start, events.at(-1)?.end ?? start);
    const next = matched[index + 1];
    let wordEnd = next && next.start > wordStart ? Math.min(word.end, next.start) : word.end;
    // Whisper sometimes gives a short opening word a zero-length timestamp.
    // Give it a brief slot and move the following word past that slot.
    if (wordEnd <= wordStart && word.end <= word.start) wordEnd = Math.min(end, next?.end ?? end, wordStart + 0.08);
    if (wordEnd > wordStart) events.push({ start: wordStart, end: wordEnd, text: word.text });
  }
  return events;
}
