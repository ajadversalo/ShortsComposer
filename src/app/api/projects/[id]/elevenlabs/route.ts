import { NextRequest, NextResponse } from 'next/server';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getProject, setNarration } from '@/lib/projects';

const ELEVENLABS_URL = 'https://api.elevenlabs.io/v1';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!getProject(id)) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'Set ELEVENLABS_API_KEY before loading ElevenLabs voices.' }, { status: 503 });
  const response = await fetch(`${ELEVENLABS_URL}/voices`, { headers: { 'xi-api-key': apiKey }, cache: 'no-store' });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) return NextResponse.json({ error: result.detail?.message ?? result.detail ?? 'Could not load ElevenLabs voices.' }, { status: response.status });
  return NextResponse.json({ voices: (result.voices ?? []).map((voice: { voice_id: string; name: string; labels?: Record<string, string> }) => ({ id: voice.voice_id, name: voice.name, labels: voice.labels ?? {} })) });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return NextResponse.json({ error: 'Set ELEVENLABS_API_KEY before generating narration.' }, { status: 503 });
  const body = await request.json().catch(() => ({})) as { text?: string; voiceId?: string; modelId?: string; filename?: string };
  const text = body.text?.trim();
  const voiceId = body.voiceId?.trim();
  if (!text) return NextResponse.json({ error: 'Enter narration text first.' }, { status: 400 });
  if (!voiceId) return NextResponse.json({ error: 'Choose an ElevenLabs voice first.' }, { status: 400 });
  const response = await fetch(`${ELEVENLABS_URL}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: body.modelId || 'eleven_multilingual_v2' }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    return NextResponse.json({ error: result.detail?.message ?? result.detail ?? 'ElevenLabs narration generation failed.' }, { status: response.status });
  }
  const audio = Buffer.from(await response.arrayBuffer());
  const filename = (body.filename || 'narration.mp3').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.mp3$/i, '') + '.mp3';
  const audioDirectory = path.join(project.folderPath, 'Audio');
  await mkdir(audioDirectory, { recursive: true });
  await writeFile(path.join(audioDirectory, filename), audio);
  setNarration(id, filename);
  return NextResponse.json({ filename });
}
