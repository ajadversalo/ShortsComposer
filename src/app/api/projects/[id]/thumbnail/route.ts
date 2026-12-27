import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getProject, getThumbnail } from '@/lib/projects';
export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
const types: Record<string,string> = { '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.webp':'image/webp', '.gif':'image/gif', '.bmp':'image/bmp' };
export async function GET(_request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id); const filename = getThumbnail(id);
  if (!project || !filename) return NextResponse.json({ error:'Thumbnail not found.' }, { status:404 });
  try {
    const thumbnailFolder = path.join(project.folderPath, 'thumbnail');
    const fallbackFolder = path.join(project.folderPath, 'Thumbnail');
    const filePath = path.join(thumbnailFolder, filename);
    const fallbackPath = path.join(fallbackFolder, filename);
    const bytes = await readFile(filePath).catch(() => readFile(fallbackPath));
    return new NextResponse(bytes, { headers:{ 'Content-Type':types[path.extname(filename).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control':'no-store' } });
  }
  catch { return NextResponse.json({ error:'Thumbnail not found.' }, { status:404 }); }
}
export async function POST() { return NextResponse.json({ error:'Project thumbnails are read from the project thumbnail folder.' }, { status:405 }); }
