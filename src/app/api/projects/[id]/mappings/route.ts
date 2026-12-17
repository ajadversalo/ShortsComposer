import { NextRequest, NextResponse } from 'next/server';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getProject, getScenes, saveScenes } from '@/lib/projects';
export const runtime = 'nodejs';
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const file = path.join(project.folderPath, 'Script', 'scenes.json');
  try { await access(file); return NextResponse.json({ filename: 'scenes.json' }); }
  catch { return NextResponse.json({ filename: null }); }
}
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  try { await unlink(path.join(project.folderPath, 'Script', 'scenes.json')); return NextResponse.json({ ok: true }); }
  catch { return NextResponse.json({ error: 'Saved JSON was not found.' }, { status: 404 }); }
}
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const body = await request.json();
  if (!Array.isArray(body.scenes) || body.scenes.some((scene: unknown) => !scene || typeof scene !== 'object' || typeof (scene as Record<string, unknown>).id !== 'string' || typeof (scene as Record<string, unknown>).image !== 'string' || typeof (scene as Record<string, unknown>).startPhrase !== 'string')) return NextResponse.json({ error: 'Invalid scene mappings.' }, { status: 400 });
  saveScenes(id, body.scenes);
  const folder = path.join(project.folderPath, 'Script'); await mkdir(folder, { recursive: true });
  const mappings = getScenes(id).map(({ image, startPhrase, includeCaption, motion, transition, transitionDuration }) => ({ image, startPhrase, ...(includeCaption === false ? { includeCaption: false } : {}), ...(motion?.type !== 'none' ? { motion } : {}), ...(transition ? { transition, transitionDuration: transitionDuration ?? 0.8 } : {}) }));
  const file = path.join(folder, 'scenes.json'); await writeFile(file, JSON.stringify(mappings, null, 2), 'utf8');
  return NextResponse.json({ filename: 'scenes.json', path: file });
}
