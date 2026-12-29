import { NextRequest, NextResponse } from 'next/server';
import { access, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { getMusic, getMusicSettings, getNarration, getOutro, getProject, getScenes, getSrt, getTransition } from '@/lib/projects';
import { randomUUID } from 'node:crypto';
import { isSceneVideo, planSceneVideoPlayback } from '@/lib/sceneVideoPlayback';
import { transitionDurationsForScenes } from '@/lib/transitionTiming';
import { currentWordEvents, matchCaptionWords, type TimedCaptionWord } from '@/lib/captionWordTiming';

export const runtime = 'nodejs';
type ExportJob = { projectName: string; output: string; progress: number; status: 'running' | 'done' | 'error'; error?: string; cancelled?: boolean; process?: ReturnType<typeof spawn> };
const jobs: Map<string, ExportJob> = (globalThis as typeof globalThis & { videoExportJobs?: Map<string, ExportJob> }).videoExportJobs ?? new Map();
(globalThis as typeof globalThis & { videoExportJobs?: Map<string, ExportJob> }).videoExportJobs = jobs;

function runFfmpeg(args: string[], job: ExportJob, durationSeconds: number) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn('ffmpeg', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    job.process = child;
    let errorText = '';
    let progressLine = '';
    child.stdout.on('data', data => {
      progressLine += String(data);
      const lines = progressLine.split(/\r?\n/); progressLine = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) job.progress = Math.min(99, Math.floor((Number(line.slice(11)) / 1_000_000 / durationSeconds) * 100));
        if (line === 'progress=end') job.progress = 100;
      }
    });
    child.stderr.on('data', chunk => { errorText += String(chunk); if (errorText.length > 6000) errorText = errorText.slice(-6000); });
    child.on('error', error => reject((error as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('FFmpeg is not installed or is not available on PATH. Install FFmpeg and FFprobe, then restart the development server.') : new Error(`Could not start FFmpeg: ${error.message}`)));
    child.on('close', code => { job.process = undefined; code === 0 ? resolve() : reject(new Error(`FFmpeg failed: ${errorText.slice(-1200)}`)); });
  });
}

function normalize(text: string) { return text.toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' '); }
function parseTime(value: string) { const match = value.match(/(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/); return match ? Number(match[1])*3600+Number(match[2])*60+Number(match[3])+Number(match[4])/1000 : 0; }
function escapeSubtitlePath(file: string) { return file.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'"); }
function assColor(value: string | undefined, fallback: string) {
  const hex = (value ?? fallback).replace('#', '').match(/^[0-9a-f]{6}$/i)?.[0] ?? fallback.replace('#', '');
  return `&H00${hex.slice(4, 6)}${hex.slice(2, 4)}${hex.slice(0, 2)}`.toUpperCase();
}
function assTime(seconds: number) {
  const totalCentiseconds = Math.max(0, Math.round(seconds * 100));
  const hours = Math.floor(totalCentiseconds / 360000);
  const minutes = Math.floor((totalCentiseconds % 360000) / 6000);
  const wholeSeconds = Math.floor((totalCentiseconds % 6000) / 100);
  const centiseconds = totalCentiseconds % 100;
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}
function highlightedWords(text: string, start: number, end: number, timedWords: TimedCaptionWord[], highlightColor: string, baseColor: string) {
  const { tokens, matched } = matchCaptionWords(text, start, end, timedWords);
  return matched.flatMap((current, position) => {
    const nextStart = matched[position + 1]?.start ?? end;
    if (nextStart <= current.start) return [];
    const highlightedIndexes = new Set(matched.slice(0, position + 1).map(item => item.tokenIndex));
    const colored = tokens.map((token, tokenPosition) => highlightedIndexes.has(tokenPosition) ? `{\\1c${highlightColor}}${token}{\\1c${baseColor}}` : token).join('');
    return [{ start: current.start, end: nextStart, text: colored }];
  });
}
function srtToAss(srt: string, style: { font: string; size: number; bold: boolean; color: string; outlineColor: string; outlineWidth: number; shadow: number; alignment: number; marginV: number; positionY?: number; glassBackground?: boolean; glassOpacity?: number; wordHighlight?: boolean; wordOnly?: boolean }, timedWords: TimedCaptionWord[] = []) {
  const glass = style.glassBackground === true;
  const glassAlpha = Math.round((1 - Math.min(0.95, Math.max(0.1, style.glassOpacity ?? 0.52))) * 255).toString(16).padStart(2, '0').toUpperCase();
  const baseColor = assColor(style.color, '#FFFFFF');
  const highlightColor = assColor('#FFD54A', '#FFD54A');
  const header = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,${style.font},${style.size},${baseColor},${baseColor},${assColor(style.outlineColor, '#000000')},${glass ? `&H${glassAlpha}000000` : '&H80000000'},${style.bold ? -1 : 0},0,0,0,100,100,0,0,1,${style.outlineWidth},${style.shadow},${style.alignment},80,80,${style.marginV},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;
  const events = srt.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/).flatMap(block => {
    const lines = block.split(/\r?\n/);
    const timeLine = lines.find(line => line.includes('-->'));
    if (!timeLine) return [];
    const [startValue, endValue] = timeLine.split('-->').map(value => value.trim());
    const start = parseTime(startValue);
    const end = parseTime(endValue);
    const textIndex = lines.indexOf(timeLine) + 1;
    const plainText = lines.slice(textIndex).join('\\N').replace(/[{}]/g, '');
    if (!plainText.trim()) return [];
    const positionTag = style.positionY === undefined ? '' : `{\\pos(540,${Math.round((style.positionY / 100) * 1920)})}`;
    if (style.wordOnly) return currentWordEvents(plainText, start, end, timedWords).map(word =>
      `Dialogue: 0,${assTime(word.start)},${assTime(word.end)},Default,,0,0,0,,${positionTag}${word.text}`,
    );
    const base = `Dialogue: 0,${assTime(start)},${assTime(end)},Default,,0,0,0,,${positionTag}${plainText}`;
    if (!style.wordHighlight) return [base];
    const overlays = highlightedWords(plainText, start, end, timedWords, highlightColor, baseColor).map(word =>
      `Dialogue: 1,${assTime(word.start)},${assTime(word.end)},Default,,0,0,0,,${positionTag}${word.text}`,
    );
    return [base, ...overlays];
  });
  return `${header}\n${events.join('\n')}\n`;
}
function lastSrtEnd(srt: string) { const ends = [...srt.matchAll(/-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})/g)].map(match => parseTime(match[1])); return ends.length ? Math.max(...ends) : 0; }
type CaptionPanelSegment = { start: number; end: number; height: number };
function captionPanelSegments(srt: string, fontSize: number, wordOnly = false): CaptionPanelSegment[] {
  const charsPerLine = Math.max(14, Math.floor(1080 / Math.max(1, fontSize * 0.58)));
  return srt.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/).flatMap(block => {
    const lines = block.split(/\r?\n/);
    const timeLine = lines.find(line => line.includes('-->'));
    if (!timeLine) return [];
    const [startValue, endValue] = timeLine.split('-->').map(value => value.trim());
    const text = lines.slice(lines.indexOf(timeLine) + 1).join(' ').trim();
    if (!text) return [];
    const lineCount = wordOnly ? 1 : Math.max(1, Math.ceil(text.length / charsPerLine));
    return [{
      start: parseTime(startValue),
      end: parseTime(endValue),
      height: Math.min(460, Math.max(120, Math.ceil(40 + lineCount * fontSize * 1.15))),
    }];
  });
}
type SrtCue = { start: number; text: string };
function srtCues(srt: string): SrtCue[] {
  return srt.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/).flatMap(block => {
    const lines = block.split(/\r?\n/);
    const timeLine = lines.find(line => line.includes('-->'));
    if (!timeLine) return [];
    const start = parseTime(timeLine.split('-->')[0]);
    const timeIndex = lines.indexOf(timeLine);
    return [{ start, text: lines.slice(timeIndex + 1).join(' ') }];
  });
}
function captionsForScenes(srt: string, starts: number[], scenes: { includeCaption?: boolean }[]): string {
  return srt.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/).filter(block => {
    const lines = block.split(/\r?\n/);
    const timeLine = lines.find(line => line.includes('-->'));
    if (!timeLine) return false;
    const start = parseTime(timeLine.split('-->')[0]);
    const sceneIndex = starts.findIndex((sceneStart, index) => start >= sceneStart && start < (starts[index + 1] ?? Number.POSITIVE_INFINITY));
    return sceneIndex >= 0 && scenes[sceneIndex]?.includeCaption !== false;
  }).join('\n\n') + '\n';
}
function editDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    let diagonal = previous[0];
    previous[0] = row;
    for (let column = 1; column <= right.length; column++) {
      const above = previous[column];
      previous[column] = left[row - 1] === right[column - 1]
        ? diagonal
        : Math.min(diagonal + 1, previous[column] + 1, previous[column - 1] + 1);
      diagonal = above;
    }
  }
  return previous[right.length];
}
function wordsMatch(left: string, right: string): boolean {
  if (left === right || left.length >= 4 && (right.includes(left) || left.includes(right))) return true;
  const longer = Math.max(left.length, right.length);
  return longer >= 5 && editDistance(left, right) <= Math.max(1, Math.floor(longer * 0.3));
}
function bestSrtStart(srt: string, phrase: string, after: number): number | undefined {
  const phraseWords = normalize(phrase).split(' ').filter(word => word.length > 2 || /\d/.test(word));
  if (!phraseWords.length) return undefined;
  const cues = srtCues(srt);
  let best: { start: number; score: number } | undefined;
  for (let startIndex = 0; startIndex < cues.length; startIndex++) {
    if (cues[startIndex].start <= after) continue;
    const words = new Set<string>();
    // Whisper may split a long scene phrase across many short subtitle cues.
    // Search a wider ordered window and tolerate normal recognition variance.
    for (let endIndex = startIndex; endIndex < Math.min(cues.length, startIndex + 10); endIndex++) {
      normalize(cues[endIndex].text).split(' ').forEach(word => { if (word.length > 2 || /\d/.test(word)) words.add(word); });
      const overlap = phraseWords.filter(word => [...words].some(candidate => wordsMatch(word, candidate))).length / phraseWords.length;
      if (!best || overlap > best.score) best = { start: cues[startIndex].start, score: overlap };
    }
  }
  const minimumOverlap = phraseWords.length >= 8 ? 0.35 : 0.5;
  return best && best.score >= minimumOverlap ? best.start : undefined;
}
function cueStartForPhrase(srt: string, phrase: string): number | undefined {
  const normalizedPhrase = normalize(phrase);
  if (!normalizedPhrase) return undefined;
  const blocks = srt.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/);
  let transcript = '';
  const starts: number[] = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/); const timeLine = lines.find(line => line.includes('-->'));
    if (!timeLine) continue;
    const start = parseTime(timeLine.split('-->')[0]);
    const text = normalize(lines.slice(lines.indexOf(timeLine)+1).join(' '));
    if (!text) continue;
    if (transcript) { transcript += ' '; starts.push(start); }
    transcript += text;
    for (let i = 0; i < text.length; i++) starts.push(start);
  }
  const first = transcript.indexOf(normalizedPhrase);
  if (first < 0 || transcript.indexOf(normalizedPhrase, first + 1) >= 0) return undefined;
  return starts[first];
}

function probeDuration(file: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffprobe', ['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',file], { windowsHide: true, stdio: ['ignore','pipe','pipe'] });
    let output = ''; let error = '';
    child.stdout.on('data', chunk => output += String(chunk)); child.stderr.on('data', chunk => error += String(chunk));
    child.on('error', e => reject((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('FFprobe is not installed or is not available on PATH. Install FFmpeg and FFprobe, then restart the development server.') : new Error(`Could not start FFprobe: ${e.message}`)));
    child.on('close', code => { const duration = Number(output.trim()); if (code === 0 && Number.isFinite(duration) && duration > 0) resolve(duration); else reject(new Error(`Could not read media duration. ${error}`)); });
  });
}

function probeHasAudio(file: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffprobe', ['-v','error','-select_streams','a:0','-show_entries','stream=index','-of','csv=p=0',file], { windowsHide: true, stdio: ['ignore','pipe','pipe'] });
    let output = ''; let error = '';
    child.stdout.on('data', chunk => output += String(chunk)); child.stderr.on('data', chunk => error += String(chunk));
    child.on('error', e => reject((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('FFprobe is not installed or is not available on PATH. Install FFmpeg and FFprobe, then restart the development server.') : new Error(`Could not start FFprobe: ${e.message}`)));
    child.on('close', code => code === 0 ? resolve(Boolean(output.trim())) : reject(new Error(`Could not inspect outro video audio. ${error}`)));
  });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  try {
    const body = await request.json().catch(() => ({})) as { captions?: boolean; transition?: string; timingMode?: 'narration' | 'music' | 'narration-music'; musicSettings?: { start?: number; volume?: number; fadeOut?: boolean }; scenes?: { id?: string; image?: string; startPhrase?: string; includeCaption?: boolean; zoom?: boolean; zoomDirection?: 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right'; duration?: number }[]; subtitleStyle?: { position?: string; positionY?: number; font?: string; size?: number; color?: string; outlineColor?: string; outlineWidth?: number; shadow?: number; bold?: boolean; glassBackground?: boolean; glassOpacity?: number; glassBorder?: boolean; blackBackground?: boolean; wordHighlight?: boolean; wordOnly?: boolean } };
    const musicMode = body.timingMode === 'music';
    const mixedMode = body.timingMode === 'narration-music';
    const burnCaptions = body.captions !== false;
    const subtitleStyle = body.subtitleStyle ?? {};
    const subtitlePosition = ({ bottom: 2, middle: 5, top: 8 } as Record<string, number>)[subtitleStyle.position ?? 'bottom'] ?? 2;
    const subtitleFont = ['Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Impact', 'Segoe UI', 'Segoe UI Semibold', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'].includes(subtitleStyle.font ?? '') ? subtitleStyle.font : 'Arial';
    // Scale the UI size for a readable 1080x1920 short-form video caption.
    const subtitleSize = Math.min(160, Math.max(24, (Number(subtitleStyle.size) || 20) * 4));
    const subtitleOutlineWidth = Math.min(8, Math.max(0, Number(subtitleStyle.outlineWidth) || 1));
    const subtitleShadow = Math.min(8, Math.max(0, Number(subtitleStyle.shadow) || 0));
    const subtitlePositionY = Number.isFinite(Number(subtitleStyle.positionY)) ? Math.min(100, Math.max(0, Number(subtitleStyle.positionY))) : undefined;
    // Keep the caption inside the 9:16 frame while still allowing fluid vertical movement.
    const subtitleMarginV = subtitlePositionY === undefined ? 100 : Math.min(500, Math.max(100, Math.round(((100 - subtitlePositionY) / 100) * 500)));
    const requestedScenes: { id: string; image: string; startPhrase: string; includeCaption: boolean; zoom: boolean; zoomDirection: 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right'; duration: number }[] = Array.isArray(body.scenes)
      ? body.scenes.filter(scene => typeof scene?.image === 'string' && scene.image).map((scene, index) => ({ id: scene.id || `scene-${index}`, image: scene.image!, startPhrase: typeof scene.startPhrase === 'string' ? scene.startPhrase : '', includeCaption: scene.includeCaption !== false, zoom: scene.zoom === true, zoomDirection: (scene.zoomDirection ?? 'center') as 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right', duration: scene.duration ?? 3 }))
      : [];
    let scenes: { id: string; image: string; startPhrase: string; includeCaption?: boolean; zoom?: boolean; zoomDirection?: string; duration?: number }[] = requestedScenes.length ? requestedScenes : getScenes(id).filter(scene => scene.image);
    if (!scenes.length) {
      const files = await readdir(path.join(project.folderPath, 'Images'), { withFileTypes: true });
      scenes = files.filter(file => file.isFile() && ['.jpg','.jpeg','.png','.webp','.mp4','.webm','.mov'].includes(path.extname(file.name).toLowerCase())).map((file, index) => ({ id: `media-${index}`, image: file.name, startPhrase: '', includeCaption: true })).sort((a,b) => a.image.localeCompare(b.image, undefined, { numeric:true, sensitivity:'base' }));
    }
    if (!scenes.length) return NextResponse.json({ error: 'Import at least one image or video before exporting.' }, { status: 400 });
    const narration = getNarration(id);
    const allowedTransitions = new Set(['cut', 'crossfade', 'dissolve', 'wipeleft', 'wiperight', 'slideleft', 'slideright', 'circleopen']);
    const transition = body.transition && allowedTransitions.has(body.transition) ? body.transition : getTransition(id);
    const srtPath = path.join(project.folderPath, 'SRT', getSrt(id) ?? 'captions.srt');
    const srt = await readFile(srtPath, 'utf8').catch(() => '');
    if (!musicMode && !srt && scenes.length > 1) return NextResponse.json({ error: 'An SRT file is required to time multiple scenes against the narration.' }, { status: 400 });
    const generatedTiming = await readFile(path.join(project.folderPath, 'Script', 'image-timing.json'), 'utf8').then(value => JSON.parse(value) as { image?: string; start?: number }[]).catch(() => []);
    const timingMatchesScenes = Array.isArray(generatedTiming) && generatedTiming.length === scenes.length && generatedTiming.every((item, index) => item.image === scenes[index].image);
    const generatedStarts = timingMatchesScenes ? generatedTiming.map(item => item.start) : [];
    const cueStarts = srtCues(srt).map(cue => cue.start);
    const hasValidCueTiming = cueStarts.length === scenes.length && cueStarts.every((start, index) => index === 0 ? start === 0 : start - cueStarts[index - 1] >= 0.25);
    const hasValidGeneratedTiming = timingMatchesScenes && generatedStarts.every((start, index) => Number.isFinite(start) && (index === 0 ? start === 0 : start! - generatedStarts[index - 1]! >= 0.25));
    if (!musicMode && timingMatchesScenes && !hasValidGeneratedTiming && cueStarts.length === scenes.length && !hasValidCueTiming) return NextResponse.json({ error: 'The generated scene timings are invalid (several scenes start at the same time). Click Transcribe MP3 again to regenerate captions and timings before exporting.' }, { status: 400 });
    const music = musicMode || mixedMode ? getMusic(id) : null;
    const requestedMusicSettings = body.musicSettings ?? getMusicSettings(id);
    if (!Number.isFinite(requestedMusicSettings.start) || requestedMusicSettings.start! < 0 || requestedMusicSettings.start! > 3600 || !Number.isFinite(requestedMusicSettings.volume) || requestedMusicSettings.volume! < 0 || requestedMusicSettings.volume! > 1) return NextResponse.json({ error: 'Music settings must have a start between 0 and 3600 seconds and a volume between 0% and 100%.' }, { status: 400 });
    if (requestedMusicSettings.fadeOut !== undefined && typeof requestedMusicSettings.fadeOut !== 'boolean') return NextResponse.json({ error: 'Audio fade setting must be on or off.' }, { status: 400 });
    const musicSettings = { start: requestedMusicSettings.start!, volume: requestedMusicSettings.volume!, fadeOut: requestedMusicSettings.fadeOut ?? getMusicSettings(id).fadeOut };
    if ((musicMode || mixedMode) && !music) return NextResponse.json({ error: mixedMode ? 'Choose a music MP3 before exporting with narration + music.' : 'Choose a music MP3 before exporting in music-only mode.' }, { status: 400 });
    if (mixedMode && !narration) return NextResponse.json({ error: 'Choose a narration MP3 before exporting with narration + music.' }, { status: 400 });
    const narrationPath = !musicMode && narration ? path.join(project.folderPath, 'Audio', narration) : undefined;
    const musicPath = music ? path.join(project.folderPath, 'Audio', 'Music', music) : undefined;
    const audioPath = musicMode ? musicPath : narrationPath;
    const audioDuration = audioPath ? await probeDuration(audioPath).catch(() => undefined) : undefined;
    const musicDuration = musicPath ? await probeDuration(musicPath).catch(() => undefined) : undefined;
    if (musicMode && !audioDuration) return NextResponse.json({ error: 'The music MP3 could not be read. Choose it again before exporting.' }, { status: 400 });
    if (mixedMode && (!audioDuration || !musicDuration)) return NextResponse.json({ error: 'The narration or music MP3 could not be read. Choose both files again before exporting.' }, { status: 400 });
    const mediaPaths = scenes.map(scene => path.join(project.folderPath, 'Images', scene.image));
    await Promise.all(mediaPaths.map(file => access(file)));
    const outro = getOutro(id);
    const hasOutroSettings = Boolean(outro.imageFilename || outro.audioFilename);
    const hasOutroVideo = Boolean(outro.videoFilename);
    if (hasOutroVideo && hasOutroSettings) return NextResponse.json({ error: 'Choose either an outro MP4 or the image/audio outro, not both.' }, { status: 400 });
    if (hasOutroSettings && !outro.imageFilename) return NextResponse.json({ error: 'Choose an outro image, or clear the unused outro setting.' }, { status: 400 });
    const outroImagePath = hasOutroSettings ? path.join(project.folderPath, 'Images', outro.imageFilename!) : undefined;
    const outroAudioPath = hasOutroSettings && outro.audioFilename ? path.join(project.folderPath, 'Audio', outro.audioFilename) : undefined;
    const outroAudioDuration = outroAudioPath ? await probeDuration(outroAudioPath) : 0;
    if (outroImagePath) await access(outroImagePath);
    if (outroAudioPath) await access(outroAudioPath);
    const outroVideoPath = hasOutroVideo ? path.join(project.folderPath, 'Videos', outro.videoFilename!) : undefined;
    if (outroVideoPath) await access(outroVideoPath);
    const outroVideoDuration = outroVideoPath ? await probeDuration(outroVideoPath) : 0;
    const outroVideoHasAudio = outroVideoPath ? await probeHasAudio(outroVideoPath) : false;
    const starts: (number | undefined)[] = [];
    scenes.forEach((scene, index) => {
      if (index === 0) { starts.push(0); return; }
      if (musicMode) { starts.push((starts[index - 1] ?? 0) + (scenes[index - 1].duration ?? 3)); return; }
      if (hasValidGeneratedTiming) { starts.push(generatedStarts[index]); return; }
      if (hasValidCueTiming) { starts.push(cueStarts[index]); return; }
      const previous = starts[index - 1] ?? 0;
      if (!srt) { starts.push(undefined); return; }
      if (!scene.startPhrase.trim()) { starts.push(index === scenes.length - 1 ? Math.max(lastSrtEnd(srt), previous + 0.25) : undefined); return; }
      const exact = cueStartForPhrase(srt, scene.startPhrase);
      const matched = exact !== undefined ? exact : bestSrtStart(srt, scene.startPhrase, previous);
      starts.push(matched !== undefined && matched > previous ? matched : undefined);
    });
    const unaligned = scenes.map((scene, index) => !musicMode && srt && index > 0 && starts[index] === undefined ? `Scene ${index + 1}${scene.startPhrase.trim() ? ` (“${scene.startPhrase.trim()}”)` : ' (missing start phrase)'}` : null).filter(Boolean);
    if (unaligned.length) return NextResponse.json({ error: `Could not align these scenes to the narration subtitles: ${unaligned.join('; ')}. Update their start phrases to match the SRT, then export again.` }, { status: 400 });
    const sceneStarts = starts as number[];
    if (sceneStarts.some((time, index) => index > 0 && time <= sceneStarts[index-1])) return NextResponse.json({ error: 'Scene phrases must appear in order.' }, { status: 400 });
    if (musicMode && scenes.some(scene => !Number.isFinite(scene.duration ?? 3) || (scene.duration ?? 3) < 1 || (scene.duration ?? 3) > 120)) return NextResponse.json({ error: 'Music-only scene durations must be between 1 and 120 seconds.' }, { status: 400 });
    const totalDuration = musicMode ? sceneStarts[sceneStarts.length - 1] + (scenes[scenes.length - 1].duration ?? 3) : Math.max(audioDuration ?? 0, srt ? lastSrtEnd(srt) : 0, sceneStarts[sceneStarts.length - 1] + 3);
    const outroDuration = hasOutroSettings ? Math.max(outro.duration ?? (outroAudioDuration || 3), outroAudioDuration) : 0;
    const finalDuration = totalDuration + (hasOutroVideo ? outro.gapDuration + outroVideoDuration : hasOutroSettings ? outro.gapDuration + outroDuration : 0);
    const durations = sceneStarts.map((time, index) => (sceneStarts[index + 1] ?? totalDuration) - time);
    const sceneTransitions = scenes.map((_, index) => index === 0 ? 'cut' : transition);
    const transitionDurations = transitionDurationsForScenes(durations, transition !== 'cut');
    const inputDurations = durations.map((duration, index) => duration + (index < scenes.length - 1 ? transitionDurations[index + 1] : 0));
    const videoFilenames = [...new Set(scenes.map(scene => scene.image).filter(isSceneVideo))];
    const videoDurations = new Map(await Promise.all(videoFilenames.map(async filename => [filename, await probeDuration(path.join(project.folderPath, 'Images', filename))] as const)));
    const sceneVideoPlayback = planSceneVideoPlayback(scenes.map(scene => scene.image), sceneStarts, inputDurations, videoDurations);
    const outputDir = path.join(project.folderPath, 'Exports');
    await mkdir(outputDir, { recursive: true });
    const jobId = randomUUID();
    const output = path.join(outputDir, `video-${jobId}.mp4`);
    const logPath = path.join(outputDir, `video-${jobId}.log.txt`);
    const captionsEnabled = !musicMode && burnCaptions && Boolean(srt) && scenes.some(scene => scene.includeCaption !== false);
    const captionText = captionsEnabled && scenes.some(scene => scene.includeCaption === false) ? captionsForScenes(srt, sceneStarts, scenes) : srt;
    const wordTimings = captionsEnabled && (subtitleStyle.wordHighlight === true || subtitleStyle.wordOnly === true)
      ? await readFile(path.join(project.folderPath, 'Script', 'word-timing.json'), 'utf8').then(value => JSON.parse(value) as TimedCaptionWord[]).catch(() => [])
      : [];
    if (captionsEnabled && (subtitleStyle.wordHighlight === true || subtitleStyle.wordOnly === true) && (!Array.isArray(wordTimings) || !wordTimings.length)) {
      return NextResponse.json({ error: 'Word captions need Whisper word timing. Use Transcribe MP3 to generate it, then export again.' }, { status: 400 });
    }
    const glassPanelSegments = captionsEnabled ? captionPanelSegments(captionText, subtitleSize, subtitleStyle.wordOnly === true) : [];
    let captionPath = srtPath;
    if (captionsEnabled) {
      captionPath = path.join(outputDir, `captions-${jobId}.ass`);
      await writeFile(captionPath, srtToAss(captionText, {
        font: subtitleFont ?? 'Arial',
        size: subtitleSize,
        bold: subtitleStyle.bold !== false,
        color: subtitleStyle.color ?? '#FFFFFF',
        outlineColor: subtitleStyle.outlineColor ?? '#000000',
        outlineWidth: subtitleOutlineWidth,
        shadow: subtitleShadow,
        alignment: subtitlePositionY === undefined ? subtitlePosition : 5,
        marginV: subtitleMarginV,
        positionY: subtitlePositionY,
        glassBackground: subtitleStyle.glassBackground,
        glassOpacity: subtitleStyle.glassOpacity,
        wordHighlight: subtitleStyle.wordHighlight === true,
        wordOnly: subtitleStyle.wordOnly === true,
      }, wordTimings), 'utf8');
    }
    const job: ExportJob = { projectName: project.name, output, progress: 0, status: 'running' };
    const startedAt = new Date();
    const startedTick = performance.now();
    jobs.set(jobId, job);
    void (async () => {
      let completed = false;
      try {
        const args = ['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats'];
        for (let i = 0; i < mediaPaths.length; i++) {
          const video = sceneVideoPlayback[i];
          if (video?.holdLastFrame) {
            const clipDuration = videoDurations.get(scenes[i].image)!;
            const tailDuration = Math.min(0.5, clipDuration);
            args.push('-ss', Math.max(0, clipDuration - tailDuration).toFixed(3), '-t', tailDuration.toFixed(3), '-an', '-i', mediaPaths[i]);
          } else if (video) args.push('-ss', video.sourceStart.toFixed(3), '-t', video.sourceDuration.toFixed(3), '-an', '-i', mediaPaths[i]);
          else args.push('-loop', '1', '-framerate', '30', '-t', inputDurations[i].toFixed(3), '-i', mediaPaths[i]);
        }
        let nextInputIndex = mediaPaths.length;
        const mainAudioIndex = audioPath && audioDuration ? nextInputIndex++ : undefined;
        if (mainAudioIndex !== undefined) {
          if (musicMode) args.push('-stream_loop', '-1');
          args.push('-i', audioPath!);
        }
        const musicAudioIndex = mixedMode && musicPath && musicDuration ? nextInputIndex++ : undefined;
        if (musicAudioIndex !== undefined) args.push('-stream_loop', '-1', '-i', musicPath!);
        const outroVideoIndex = hasOutroVideo ? nextInputIndex++ : undefined;
        if (outroVideoIndex !== undefined) args.push('-i', outroVideoPath!);
        const outroImageIndex = hasOutroSettings ? nextInputIndex++ : undefined;
        if (outroImageIndex !== undefined) args.push('-loop', '1', '-framerate', '30', '-t', outroDuration.toFixed(3), '-i', outroImagePath!);
        const outroAudioIndex = outroAudioPath ? nextInputIndex++ : undefined;
        if (outroAudioIndex !== undefined) args.push('-i', outroAudioPath!);
        const filters = mediaPaths.map((_, index) => {
          const inputDuration = inputDurations[index];
          const frameCount = Math.max(1, Math.round(inputDuration * 30));
          const zoomDirection = scenes[index]?.zoomDirection ?? 'center';
          const zoomX = zoomDirection.includes('left') ? '0' : zoomDirection.includes('right') ? '(iw-iw/zoom)' : '(iw-iw/zoom)/2';
          const zoomY = zoomDirection.includes('top') ? '0' : zoomDirection.includes('bottom') ? '(ih-ih/zoom)' : '(ih-ih/zoom)/2';
          // Zoompan crops at integer input pixels. Work at 2x resolution in 4:4:4 so
          // the crop can move in half-output-pixel increments rather than two-pixel jumps.
          const zoom = scenes[index]?.zoom === true ? `,scale=2160:3840:flags=lanczos,format=yuv444p,zoompan=z='min(1+max(on-1,0)/${Math.max(1, frameCount - 1)}*0.1,1.1)':x='${zoomX}':y='${zoomY}':d=1:s=1080x1920:fps=30` : '';
          const video = sceneVideoPlayback[index];
          const lastFrame = video?.holdLastFrame ? 'reverse,trim=end_frame=1,setpts=PTS-STARTPTS,' : '';
          const pad = video ? `,tpad=stop_mode=clone:stop_duration=${inputDuration.toFixed(3)},trim=duration=${inputDuration.toFixed(3)}` : '';
          return `[${index}:v]${lastFrame}scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30${zoom},format=yuv420p${pad},setpts=PTS-STARTPTS[v${index}]`;
        });
        const hasOutro = hasOutroSettings || hasOutroVideo;
        const musicInputIndex = mixedMode ? musicAudioIndex : musicMode ? mainAudioIndex : undefined;
        if (musicInputIndex !== undefined) {
          const delay = Math.round(musicSettings.start * 1000);
          filters.push(`[${musicInputIndex}:a:0]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,volume=${musicSettings.volume.toFixed(3)},adelay=${delay}|${delay},apad,atrim=duration=${finalDuration.toFixed(3)},asetpts=PTS-STARTPTS[musicbed]`);
        }
        if (mixedMode && mainAudioIndex !== undefined) {
          filters.push(`[${mainAudioIndex}:a:0]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=duration=${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS[voice]`);
          if (!hasOutro) filters.push('[voice][musicbed]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[mainmix]');
        }
        if (mediaPaths.length > 1 && sceneTransitions.some(type => type !== 'cut')) {
          let previous = '[v0]';
          for (let index = 1; index < mediaPaths.length; index++) {
            const outputLabel = index === mediaPaths.length - 1 ? '[outv]' : `[x${index}]`;
            const duration = transitionDurations[index] || 0.001;
            const xfadeType = sceneTransitions[index] === 'crossfade' || sceneTransitions[index] === 'cut' ? 'fade' : sceneTransitions[index];
            filters.push(`${previous}[v${index}]xfade=transition=${xfadeType}:duration=${duration.toFixed(3)}:offset=${sceneStarts[index].toFixed(3)}${outputLabel}`);
            previous = outputLabel;
          }
        } else {
          const concatInputs = mediaPaths.map((_, index) => `[v${index}]`).join('');
          filters.push(`${concatInputs}concat=n=${mediaPaths.length}:v=1:a=0[outv]`);
        }
        let videoLabel = '[outv]';
        if (captionsEnabled) {
          let captionBase = '[outv]';
          if ((subtitleStyle.glassBackground === true || subtitleStyle.blackBackground === true) && glassPanelSegments.length > 0) {
            const glassOpacity = Math.min(0.95, Math.max(0.1, Number(subtitleStyle.glassOpacity) || 0.52));
            const panelWidth = 1080;
            const panelCount = Math.max(1, glassPanelSegments.length);
            let currentGlassLabel = '[glassinput0]';
            if (subtitleStyle.blackBackground === true) {
              filters.push('[outv]null[glassinput0]');
            } else {
              const splitLabels = Array.from({ length: panelCount + 1 }, (_, index) => `[glassinput${index}]`).join('');
              filters.push(`[outv]split=${panelCount + 1}${splitLabels}`);
            }
            for (let index = 0; index < glassPanelSegments.length; index++) {
              const segment = glassPanelSegments[index];
              const panelHeight = segment.height;
              const panelX = 0;
              const panelY = Math.max(0, Math.min(1920 - panelHeight, Math.round(((subtitlePositionY ?? 88) / 100) * 1920 - panelHeight / 2)));
              const panelSource = `[glassinput${index + 1}]`;
              const panelLabel = `[glasspanel${index}]`;
              if (subtitleStyle.blackBackground === true) {
                filters.push(`color=c=black@${glassOpacity.toFixed(2)}:s=${panelWidth}x${panelHeight}:r=30:d=${finalDuration.toFixed(3)},format=rgba${panelLabel}`);
              } else {
                filters.push(`${panelSource}crop=${panelWidth}:${panelHeight}:${panelX}:${panelY},boxblur=14:2,colorchannelmixer=aa=${glassOpacity.toFixed(2)}${panelLabel}`);
              }
              let visiblePanel = panelLabel;
              if (subtitleStyle.glassBorder !== false) {
                visiblePanel = `[glassborder${index}]`;
                filters.push(`${panelLabel}drawbox=x=0:y=0:w=${panelWidth}:h=${panelHeight}:color=white@0.24:t=2${visiblePanel}`);
              }
              if (subtitleStyle.glassBorder === false) {
                filters.push(`${currentGlassLabel}${panelLabel}overlay=${panelX}:${panelY}:format=auto:enable='between(t,${segment.start.toFixed(3)},${segment.end.toFixed(3)})'[glassmix${index}]`);
              } else {
                filters.push(`${currentGlassLabel}${visiblePanel}overlay=${panelX}:${panelY}:format=auto:enable='between(t,${segment.start.toFixed(3)},${segment.end.toFixed(3)})'[glassmix${index}]`);
              }
              currentGlassLabel = `[glassmix${index}]`;
            }
            filters.push(`${currentGlassLabel}null[glassvideo]`);
            captionBase = '[glassvideo]';
          }
          filters.push(`${captionBase}ass=filename='${escapeSubtitlePath(captionPath)}'[captioned]`);
          videoLabel = '[captioned]';
        }
        if (hasOutroVideo && outroVideoIndex !== undefined) {
          filters.push(`${videoLabel}tpad=stop_mode=clone:stop_duration=${totalDuration.toFixed(3)},trim=duration=${totalDuration.toFixed(3)},setpts=PTS-STARTPTS[mainv]`);
          if (outro.gapDuration > 0) filters.push(`color=c=black:s=1080x1920:r=30:d=${outro.gapDuration.toFixed(3)},format=yuv420p,setpts=PTS-STARTPTS[blackgap]`);
          filters.push(`[${outroVideoIndex}:v:0]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,format=yuv420p,setpts=PTS-STARTPTS,trim=duration=${outroVideoDuration.toFixed(3)}[outroclip]`);
          const videoSegments = ['[mainv]'];
          if (outro.gapDuration > 0) videoSegments.push('[blackgap]');
          videoSegments.push('[outroclip]');
          filters.push(`${videoSegments.join('')}concat=n=${videoSegments.length}:v=1:a=0[finalv]`);
          if (mixedMode) filters.push('[voice]anull[mainaudio]');
          else if (musicMode) filters.push(`anullsrc=r=48000:cl=stereo:d=${totalDuration.toFixed(3)}[mainaudio]`);
          else if (mainAudioIndex !== undefined) filters.push(`[${mainAudioIndex}:a:0]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=duration=${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS[mainaudio]`);
          else filters.push(`anullsrc=r=48000:cl=stereo:d=${totalDuration.toFixed(3)}[mainaudio]`);
          if (outro.gapDuration > 0) filters.push(`anullsrc=r=48000:cl=stereo:d=${outro.gapDuration.toFixed(3)}[silence]`);
          if (outroVideoHasAudio) filters.push(`[${outroVideoIndex}:a:0]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=duration=${outroVideoDuration.toFixed(3)},asetpts=PTS-STARTPTS[outroaudio]`);
          else filters.push(`anullsrc=r=48000:cl=stereo:d=${outroVideoDuration.toFixed(3)}[outroaudio]`);
          const audioSegments = ['[mainaudio]'];
          if (outro.gapDuration > 0) audioSegments.push('[silence]');
          audioSegments.push('[outroaudio]');
          filters.push(`${audioSegments.join('')}concat=n=${audioSegments.length}:v=0:a=1[finalaudio]`);
        } else if (hasOutroSettings && outroImageIndex !== undefined) {
          filters.push(`${videoLabel}tpad=stop_mode=clone:stop_duration=${totalDuration.toFixed(3)},trim=duration=${totalDuration.toFixed(3)},setpts=PTS-STARTPTS[mainv]`);
          if (outro.gapDuration > 0) filters.push(`color=c=black:s=1080x1920:r=30:d=${outro.gapDuration.toFixed(3)},format=yuv420p,setpts=PTS-STARTPTS[blackgap]`);
          filters.push(`[${outroImageIndex}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,format=yuv420p,setpts=PTS-STARTPTS,trim=duration=${outroDuration.toFixed(3)}[outroclip]`);
          const videoSegments = ['[mainv]'];
          if (outro.gapDuration > 0) videoSegments.push('[blackgap]');
          videoSegments.push('[outroclip]');
          filters.push(`${videoSegments.join('')}concat=n=${videoSegments.length}:v=1:a=0[finalv]`);
          if (mixedMode) filters.push('[voice]anull[mainaudio]');
          else if (musicMode) filters.push(`anullsrc=r=48000:cl=stereo:d=${totalDuration.toFixed(3)}[mainaudio]`);
          else if (mainAudioIndex !== undefined) filters.push(`[${mainAudioIndex}:a:0]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=duration=${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS[mainaudio]`);
          else filters.push(`anullsrc=r=48000:cl=stereo:d=${totalDuration.toFixed(3)}[mainaudio]`);
          if (outro.gapDuration > 0) filters.push(`anullsrc=r=48000:cl=stereo:d=${outro.gapDuration.toFixed(3)}[silence]`);
          if (outroAudioIndex !== undefined) filters.push(`[${outroAudioIndex}:a:0]aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=duration=${outroDuration.toFixed(3)},asetpts=PTS-STARTPTS[outroaudio]`);
          else filters.push(`anullsrc=r=48000:cl=stereo:d=${outroDuration.toFixed(3)}[outroaudio]`);
          const audioSegments = ['[mainaudio]'];
          if (outro.gapDuration > 0) audioSegments.push('[silence]');
          audioSegments.push('[outroaudio]');
          filters.push(`${audioSegments.join('')}concat=n=${audioSegments.length}:v=0:a=1[finalaudio]`);
        } else {
          filters.push(`${videoLabel}tpad=stop_mode=clone:stop_duration=${totalDuration.toFixed(3)},trim=duration=${totalDuration.toFixed(3)},setpts=PTS-STARTPTS[finalv]`);
        }
        if (musicInputIndex !== undefined && hasOutro) filters.push(`[finalaudio][musicbed]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,atrim=duration=${finalDuration.toFixed(3)}[finalmix]`);
        const audioLabel = hasOutro ? (musicInputIndex !== undefined ? '[finalmix]' : '[finalaudio]')
          : mixedMode ? '[mainmix]'
          : musicMode && musicInputIndex !== undefined ? '[musicbed]'
          : mainAudioIndex !== undefined ? `[${mainAudioIndex}:a:0]` : undefined;
        if (audioLabel) {
          const padNarration = !hasOutro && !mixedMode && !musicMode ? `apad,atrim=duration=${finalDuration.toFixed(3)},asetpts=PTS-STARTPTS,` : '';
          const fadeDuration = Math.min(2, finalDuration);
          const fadeStart = finalDuration - fadeDuration;
          const finalAudioFilter = musicSettings.fadeOut ? `afade=t=out:st=${fadeStart.toFixed(3)}:d=${fadeDuration.toFixed(3)}` : 'anull';
          filters.push(`${audioLabel}${padNarration}${finalAudioFilter}[outputaudio]`);
        }
        args.push('-filter_complex', filters.join(';'), '-map', '[finalv]');
        if (audioLabel) args.push('-map', '[outputaudio]', '-c:a', 'aac', '-profile:a', 'aac_low', '-b:a', '192k', '-ar', '48000');
        args.push('-c:v', 'libx264', '-profile:v', 'main', '-level:v', '4.1', '-pix_fmt', 'yuv420p', '-tag:v', 'avc1', '-r', '30', '-preset', 'medium', '-crf', '20', '-t', finalDuration.toFixed(3), '-movflags', '+faststart', output);
        await runFfmpeg(args, job, finalDuration); job.progress = 100; completed = true;
      } catch (error) { if (!job.cancelled) { job.status = 'error'; job.error = error instanceof Error ? error.message : 'Video export failed.'; } }
      finally {
        const finishedAt = new Date();
        const elapsedSeconds = ((performance.now() - startedTick) / 1000).toFixed(3);
        const status = job.cancelled ? 'cancelled' : completed ? 'completed' : 'failed';
        const log = [
          `Project: ${project.name}`,
          `Video: ${path.basename(output)}`,
          `Status: ${status}`,
          `Started: ${startedAt.toISOString()}`,
          `Finished: ${finishedAt.toISOString()}`,
          `Export time: ${elapsedSeconds} seconds`,
          ...(job.error ? [`Error: ${job.error}`] : []),
        ].join('\n') + '\n';
        try {
          await writeFile(logPath, log, 'utf8');
          if (completed && !job.cancelled) job.status = 'done';
        } catch (error) {
          if (!job.cancelled) {
            job.status = 'error';
            job.error = `Could not save the export log: ${error instanceof Error ? error.message : String(error)}`;
          }
        } finally {
          if (captionPath !== srtPath) await rm(captionPath, { force: true });
        }
      }
    })();
    return NextResponse.json({ jobId }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not create the video.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!getProject(id)) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const jobId = request.nextUrl.searchParams.get('jobId');
  const job = jobId ? jobs.get(jobId) : undefined;
  if (!job) return NextResponse.json({ error: 'Export job not found.' }, { status: 404 });
  if (job.status === 'running') {
    job.cancelled = true;
    job.process?.kill();
    job.status = 'error';
    job.error = 'Export cancelled.';
  }
  return NextResponse.json({ ok: true });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = getProject(id);
  const jobId = request.nextUrl.searchParams.get('jobId');
  const job = jobId ? jobs.get(jobId) : undefined;
  if (!project || !job) return NextResponse.json({ error: 'Export job not found.' }, { status: 404 });
  if (job.status === 'error') return NextResponse.json({ error: job.error }, { status: 500 });
  if (job.status !== 'done') return NextResponse.json({ status: job.status, progress: job.progress });
  if (request.nextUrl.searchParams.get('download') !== '1') return NextResponse.json({ status: job.status, progress: 100 });
  const bytes = await readFile(job.output);
  await rm(job.output, { force: true }); jobs.delete(jobId!);
  return new NextResponse(bytes, { headers: { 'Content-Type': 'video/mp4', 'Content-Disposition': `attachment; filename="${job.projectName.replace(/[^a-z0-9-_]+/gi, '-')}.mp4"`, 'Content-Length': String(bytes.byteLength) } });
}
