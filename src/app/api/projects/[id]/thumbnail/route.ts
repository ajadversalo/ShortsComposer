import { NextRequest, NextResponse } from 'next/server';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getProject, getThumbnail, setThumbnail } from '@/lib/projects';
export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
const types: Record<string,string> = { '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.webp':'image/webp' };
export async function GET(_request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id); const filename = getThumbnail(id);
  if (!project || !filename) return NextResponse.json({ error:'Thumbnail not found.' }, { status:404 });
  try { return new NextResponse(await readFile(path.join(project.folderPath, 'Thumbnail', filename)), { headers:{ 'Content-Type':types[path.extname(filename).toLowerCase()], 'Cache-Control':'no-store' } }); }
  catch { return NextResponse.json({ error:'Thumbnail not found.' }, { status:404 }); }
}
export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error:'Project not found.' }, { status:404 });
  const data = await request.formData(); const file = data.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error:'Choose an image.' }, { status:400 });
  const ext = path.extname(file.name).toLowerCase();
  if (!types[ext] || !file.type.startsWith('image/')) return NextResponse.json({ error:'Use PNG, JPEG or WebP.' }, { status:415 });
  const filename = `thumbnail${ext}`;
  const folder = path.join(project.folderPath, 'Thumbnail'); await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, filename), Buffer.from(await file.arrayBuffer()));
  setThumbnail(id, filename);
  return NextResponse.json({ filename });
}
