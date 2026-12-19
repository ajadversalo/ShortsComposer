import { NextRequest, NextResponse } from 'next/server';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getOutro, getProject, setOutro } from '@/lib/projects';

export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  const { id } = await params;
  if (!getProject(id)) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  return NextResponse.json(getOutro(id));
}

export async function PUT(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const body = await request.json().catch(() => ({})) as { imageFilename?: unknown; videoFilename?: unknown; gapDuration?: unknown; duration?: unknown };
  const imageFilename = body.imageFilename === null || body.imageFilename === '' ? null : body.imageFilename;
  if (imageFilename !== null && (typeof imageFilename !== 'string' || path.basename(imageFilename) !== imageFilename || !['.png', '.jpg', '.jpeg', '.webp'].includes(path.extname(imageFilename).toLowerCase()))) {
    return NextResponse.json({ error: 'Choose a valid outro image.' }, { status: 400 });
  }
  if (typeof imageFilename === 'string') {
    try { await access(path.join(project.folderPath, 'Images', imageFilename)); }
    catch { return NextResponse.json({ error: 'The selected outro image is missing from this project.' }, { status: 400 }); }
  }
  const videoFilename = body.videoFilename === null || body.videoFilename === '' ? null : body.videoFilename;
  if (videoFilename !== null && (typeof videoFilename !== 'string' || path.basename(videoFilename) !== videoFilename || path.extname(videoFilename).toLowerCase() !== '.mp4')) return NextResponse.json({ error: 'Choose a valid outro MP4.' }, { status: 400 });
  if (typeof videoFilename === 'string') {
    try { await access(path.join(project.folderPath, 'Videos', videoFilename)); }
    catch { return NextResponse.json({ error: 'The selected outro video is missing from this project.' }, { status: 400 }); }
  }
  const gapDuration = Number(body.gapDuration);
  const duration = body.duration === null || body.duration === '' || body.duration === undefined ? null : Number(body.duration);
  if (!Number.isFinite(gapDuration) || gapDuration < 0 || gapDuration > 10) return NextResponse.json({ error: 'Black pause must be between 0 and 10 seconds.' }, { status: 400 });
  if (duration !== null && (!Number.isFinite(duration) || duration < 0.5 || duration > 120)) return NextResponse.json({ error: 'Outro slide duration must be between 0.5 and 120 seconds.' }, { status: 400 });
  const current = getOutro(id);
  const updated = { ...current, imageFilename, videoFilename, gapDuration, duration };
  setOutro(id, updated);
  return NextResponse.json(updated);
}

export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const data = await request.formData();
  const file = data.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose an MP3 or MP4 outro file.' }, { status: 415 });
  const isVideo = file.name.toLowerCase().endsWith('.mp4') && (file.type === 'video/mp4' || file.type === 'application/octet-stream');
  const isAudio = file.name.toLowerCase().endsWith('.mp3') && (file.type === 'audio/mpeg' || file.type === 'application/octet-stream');
  if (!isVideo && !isAudio) return NextResponse.json({ error: 'Choose an MP3 audio file or MP4 video file for the outro.' }, { status: 415 });
  const folder = path.join(project.folderPath, isVideo ? 'Videos' : 'Audio');
  await mkdir(folder, { recursive: true });
  const safeName = path.basename(file.name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'outro.mp3';
  const filename = `outro-${safeName}`;
  await writeFile(path.join(folder, filename), Buffer.from(await file.arrayBuffer()));
  const current = getOutro(id);
  const updated = isVideo
    ? { ...current, imageFilename: null, audioFilename: null, videoFilename: filename }
    : { ...current, videoFilename: null, audioFilename: filename };
  setOutro(id, updated);
  return NextResponse.json(updated);
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  const { id } = await params;
  if (!getProject(id)) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  setOutro(id, { imageFilename: null, audioFilename: null, videoFilename: null, gapDuration: 1, duration: null });
  return NextResponse.json({ ok: true });
}
