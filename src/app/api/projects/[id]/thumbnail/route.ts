import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getProject, getThumbnailPath } from '@/lib/projects';
export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
const types: Record<string,string> = { '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.webp':'image/webp', '.gif':'image/gif', '.bmp':'image/bmp', '.avif':'image/avif', '.svg':'image/svg+xml' };
export async function GET(_request: NextRequest, { params }: Context) {
  const { id } = await params; const project = getProject(id);
  const filePath = project ? getThumbnailPath(project) : null;
  if (!filePath) return NextResponse.json({ error:'Thumbnail not found.' }, { status:404 });
  try {
    const bytes = await readFile(filePath);
    return new NextResponse(bytes, { headers:{ 'Content-Type':types[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control':'no-store' } });
  }
  catch { return NextResponse.json({ error:'Thumbnail not found.' }, { status:404 }); }
}
export async function POST() { return NextResponse.json({ error:'Project thumbnails are read from the project thumbnail folder.' }, { status:405 }); }
