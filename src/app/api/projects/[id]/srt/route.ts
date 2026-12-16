import { NextRequest, NextResponse } from 'next/server';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getProject, getSrt, setSrt } from '@/lib/projects';
export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
export async function GET(request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const filename = getSrt(id) ?? 'captions.srt';
  const file = path.join(project.folderPath, 'SRT', filename);
  if (request.nextUrl.searchParams.get('info') === '1') { try { await readFile(file); return NextResponse.json({ filename }); } catch { return NextResponse.json({ filename: null }); } }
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
