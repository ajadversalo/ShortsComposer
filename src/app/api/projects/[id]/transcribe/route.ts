import { NextResponse } from 'next/server';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { getNarration, getProject, getScenes, setSrt } from '@/lib/projects';
import { createTimingJson, type TranscriptSegment } from '@/lib/transcriptionTiming';

export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
type ScriptBlock = { text: string };

function runWhisper(audioPath: string, prompt: string): Promise<{ language?: string; duration?: number; segments: TranscriptSegment[] }> {
  // Prefer the normal Python command. On Windows, `py` may exist without a
  // registered interpreter even when `python` is correctly installed.
  const python = process.env.WHISPER_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const script = path.join(process.cwd(), 'scripts', 'transcribe.py');
  return new Promise((resolve, reject) => {
    const child = spawn(python, [script, audioPath, prompt], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.on('error', error => reject(new Error(`Could not start local Whisper. Set WHISPER_PYTHON if Python is not on PATH. ${error.message}`)));
    child.on('close', code => {
      let result: { error?: string; language?: string; duration?: number; segments?: TranscriptSegment[] };
      try { result = JSON.parse(stdout); } catch { reject(new Error(stderr.trim() || 'Local Whisper returned invalid output.')); return; }
      if (code !== 0 || result.error || !Array.isArray(result.segments)) { reject(new Error(result.error || stderr.trim() || 'Local Whisper transcription failed.')); return; }
      resolve({ language: result.language, duration: result.duration, segments: result.segments });
    });
  });
}

function timestamp(seconds: number): string {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(milliseconds / 3600000);
  const minutes = Math.floor((milliseconds % 3600000) / 60000);
  const secondsPart = Math.floor((milliseconds % 60000) / 1000);
  const millisPart = milliseconds % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secondsPart).padStart(2, '0')},${String(millisPart).padStart(3, '0')}`;
}

function parseScript(value: string): ScriptBlock[] {
  const blocks: ScriptBlock[] = [];
  let current: string[] = [];
  const finish = () => {
    const text = current.join(' ').replace(/\s+/g, ' ').trim();
    if (text) blocks.push({ text });
    current = [];
  };
  for (const raw of value.split(/\r?\n/)) {
    const line = raw.trim();
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (numbered) {
      finish();
      current.push(numbered[1].replace(/\*\*/g, '').replace(/[^\s]+\.(?:png|jpe?g|webp|mp4|webm|mov)\b/i, '').trim());
    } else if (line) current.push(line.replace(/\*\*/g, '').trim());
  }
  finish();
  return blocks;
}

function createSrt(segments: TranscriptSegment[]): string {
  return segments.map((segment, index) => `${index + 1}\n${timestamp(segment.start)} --> ${timestamp(segment.end)}\n${segment.text}\n`).join('\n');
}

function createScriptSrt(blocks: ScriptBlock[], starts: (number | null)[], duration: number): string {
  return blocks.map((block, index) => {
    const start = starts[index] ?? (index ? starts[index - 1] ?? 0 : 0);
    const end = starts[index + 1] ?? duration;
    return `${index + 1}\n${timestamp(start)} --> ${timestamp(Math.max(start + 0.5, end))}\n${block.text}\n`;
  }).join('\n');
}

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const narration = getNarration(id);
  if (!narration) return NextResponse.json({ error: 'Upload an MP3 narration before transcribing.' }, { status: 400 });
  const audioPath = path.join(project.folderPath, 'Audio', narration);
  try { await access(audioPath); } catch { return NextResponse.json({ error: 'The narration MP3 is missing.' }, { status: 404 }); }

  try {
    const scenes = getScenes(id).filter(scene => scene.image);
    const transcript = await runWhisper(audioPath, scenes.map(scene => scene.startPhrase.trim()).filter(Boolean).join(' '));
    const srtFolder = path.join(project.folderPath, 'SRT');
    const scriptFolder = path.join(project.folderPath, 'Script');
    await Promise.all([mkdir(srtFolder, { recursive: true }), mkdir(scriptFolder, { recursive: true })]);
    const timing = createTimingJson(scenes, transcript.segments, transcript.duration || transcript.segments.at(-1)?.end || 0);
    const unmatchedScenes = timing.flatMap((item, index) => item.start === null ? [index + 1] : []);
    if (unmatchedScenes.length) return NextResponse.json({ error: `Whisper could not locate the start of scene ${unmatchedScenes[0]} in the audio. No caption or timing files were changed.` }, { status: 422 });
    const compressedScene = timing.findIndex((item, index) => index > 0 && item.start !== null && timing[index - 1].start !== null && item.start - timing[index - 1].start! < 0.25);
    if (compressedScene >= 0) return NextResponse.json({ error: `Whisper placed scene ${compressedScene + 1} less than a quarter-second after the previous scene. No caption or timing files were changed; check the narration and scene phrases.` }, { status: 422 });
    const body = await request.json().catch(() => ({})) as { script?: unknown };
    const scriptBlocks = typeof body.script === 'string' ? parseScript(body.script) : [];
    const silentFinalScene = scenes.length > 1 && !scenes.at(-1)!.startPhrase.trim();
    const scriptMatchesScenes = scriptBlocks.length === scenes.length ||
      silentFinalScene && scriptBlocks.length === scenes.length - 1;
    if (typeof body.script === 'string' && body.script.trim() && !scriptMatchesScenes) return NextResponse.json({ error: `The numbered script has ${scriptBlocks.length} narrated scenes, but the project has ${scenes.length} scenes. Only the final scene may omit narration. No caption or timing files were changed.` }, { status: 422 });
    const useScript = scriptMatchesScenes && scriptBlocks.length > 0;
    const srt = useScript ? createScriptSrt(scriptBlocks, timing.map(item => item.start), transcript.duration || transcript.segments.at(-1)?.end || 0) : createSrt(transcript.segments);
    await writeFile(path.join(srtFolder, 'captions.srt'), srt, 'utf8');
    setSrt(id, 'captions.srt');
    await writeFile(path.join(scriptFolder, 'image-timing.json'), JSON.stringify(timing, null, 2), 'utf8');
    await writeFile(path.join(scriptFolder, 'word-timing.json'), JSON.stringify(transcript.segments.flatMap(segment => segment.words ?? []), null, 2), 'utf8');
    return NextResponse.json({ srtFilename: 'captions.srt', timingFilename: 'image-timing.json', srt, timingJson: JSON.stringify(timing, null, 2), usedScript: useScript, language: transcript.language, segmentCount: transcript.segments.length, unmatchedScenes: timing.filter(item => !item.matched).map(item => item.image) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Local Whisper transcription failed.' }, { status: 503 });
  }
}
