import { NextRequest, NextResponse } from 'next/server';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getNarration, getProject, setNarration } from '@/lib/projects';
export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const filename = getNarration(id);
  if (!filename) return NextResponse.json({ filename: null });
  if (request.nextUrl.searchParams.get('info') === '1') return NextResponse.json({ filename });
  try { return new NextResponse(await readFile(path.join(project.folderPath, 'Audio', filename)), { headers: { 'Content-Type': 'audio/mpeg', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'no-store' } }); }
  catch { return NextResponse.json({ error: 'Narration file is missing.' }, { status: 404 }); }
}

export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const data = await request.formData(); const file = data.get('file');
  if (!(file instanceof File) || (!file.name.toLowerCase().endsWith('.mp3') && file.type !== 'audio/mpeg')) return NextResponse.json({ error: 'Choose a valid MP3 narration file.' }, { status: 415 });
  const folder = path.join(project.folderPath, 'Audio'); await mkdir(folder, { recursive: true });
  const filename = file.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'narration.mp3';
  const previous = getNarration(id);
  if (previous && previous !== filename) await unlink(path.join(folder, previous)).catch(() => undefined);
  await writeFile(path.join(folder, filename), Buffer.from(await file.arrayBuffer()));
  setNarration(id, filename);
  return NextResponse.json({ filename });
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const filename = getNarration(id);
  if (filename) await unlink(path.join(project.folderPath, 'Audio', filename)).catch(() => undefined);
  setNarration(id, '');
  return NextResponse.json({ ok: true });
}
