import { NextRequest, NextResponse } from 'next/server';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getProject, getSrt, setSrt } from '@/lib/projects';
export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };

async function findSrtFile(folder: string, projectId: string): Promise<string | null> {
  let names: string[];
  try {
    names = (await readdir(folder, { withFileTypes: true }))
      .filter(entry => entry.isFile() && path.extname(entry.name).toLowerCase() === '.srt')
      .map(entry => entry.name);
  } catch { return null; }
  const remembered = getSrt(projectId);
  const filename = names.find(name => name === remembered)
    ?? names.find(name => name.toLowerCase() === 'captions.srt')
    ?? names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))[0];
  if (filename && filename !== remembered) setSrt(projectId, filename);
  return filename ?? null;
}

export async function GET(request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const folder = path.join(project.folderPath, 'SRT');
  const filename = await findSrtFile(folder, id);
  if (request.nextUrl.searchParams.get('info') === '1') return NextResponse.json({ filename });
  if (!filename) return NextResponse.json({ error: 'No SRT file has been imported.' }, { status: 404 });
  const file = path.join(folder, filename);
  try { return new NextResponse(await readFile(file), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
  catch { return NextResponse.json({ error: 'No SRT file has been imported.' }, { status: 404 }); }
}
export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const form = await request.formData(); const file = form.get('file');
  if (!(file instanceof File) || path.extname(file.name).toLowerCase() !== '.srt') return NextResponse.json({ error: 'Choose an SRT subtitle file.' }, { status: 415 });
  const content = await file.text();
  if (!content.trim() || !/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(content)) return NextResponse.json({ error: 'This file does not contain valid SRT timestamp cues.' }, { status: 400 });
  const folder = path.join(project.folderPath, 'SRT'); await mkdir(folder, { recursive: true });
  const filename = file.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'captions.srt';
  const previous = getSrt(id);
  if (previous && previous !== filename) await unlink(path.join(folder, previous)).catch(() => undefined);
  await writeFile(path.join(folder, filename), content, 'utf8');
  setSrt(id, filename);
  return NextResponse.json({ filename });
}
