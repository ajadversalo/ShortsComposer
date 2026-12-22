import { NextRequest, NextResponse } from 'next/server';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getMusic, getProject, setMusic } from '@/lib/projects';

export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const filename = getMusic(id);
  if (request.nextUrl.searchParams.get('info') === '1') return NextResponse.json({ filename });
  if (!filename) return NextResponse.json({ error: 'No music file selected.' }, { status: 404 });
  try {
    return new NextResponse(await readFile(path.join(project.folderPath, 'Audio', 'Music', filename)), { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Music file is missing.' }, { status: 404 });
  }
}

export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const data = await request.formData();
  const file = data.get('file');
  if (!(file instanceof File) || (!file.name.toLowerCase().endsWith('.mp3') && file.type !== 'audio/mpeg')) return NextResponse.json({ error: 'Choose an MP3 music file.' }, { status: 415 });
  const folder = path.join(project.folderPath, 'Audio', 'Music');
  await mkdir(folder, { recursive: true });
  const filename = 'music.mp3';
  await writeFile(path.join(folder, filename), Buffer.from(await file.arrayBuffer()));
  setMusic(id, filename);
  return NextResponse.json({ filename });
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const filename = getMusic(id);
  if (filename) await unlink(path.join(project.folderPath, 'Audio', 'Music', filename)).catch(() => undefined);
  setMusic(id, null);
  return NextResponse.json({ ok: true });
}
