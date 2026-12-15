import { NextRequest, NextResponse } from 'next/server';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getProject } from '@/lib/projects';
export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
export async function GET(request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const file = path.join(project.folderPath, 'SRT', 'captions.srt');
  if (request.nextUrl.searchParams.get('info') === '1') { try { await readFile(file); return NextResponse.json({ filename: 'captions.srt' }); } catch { return NextResponse.json({ filename: null }); } }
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
  await writeFile(path.join(folder, 'captions.srt'), content, 'utf8');
  return NextResponse.json({ filename: 'captions.srt' });
}
