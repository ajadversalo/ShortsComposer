import { NextRequest, NextResponse } from 'next/server';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getProjectGroupThumbnail, listProjectGroups, setProjectGroupThumbnail } from '@/lib/projects';

export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
const types: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const thumbnailsFolder = path.join(process.cwd(), 'data', 'category-thumbnails');

export async function GET(_request: NextRequest, { params }: Context) {
  const { id } = await params;
  const filename = getProjectGroupThumbnail(id);
  if (!filename) return NextResponse.json({ error: 'Category thumbnail not found.' }, { status: 404 });
  try {
    return new NextResponse(await readFile(path.join(thumbnailsFolder, filename)), {
      headers: { 'Content-Type': types[path.extname(filename).toLowerCase()], 'Cache-Control': 'no-store' },
    });
  } catch {
    return NextResponse.json({ error: 'Category thumbnail not found.' }, { status: 404 });
  }
}

export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params;
  if (!listProjectGroups().some(group => group.id === id)) return NextResponse.json({ error: 'Category not found.' }, { status: 404 });
  const data = await request.formData();
  const file = data.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose an image.' }, { status: 400 });
  const ext = path.extname(file.name).toLowerCase();
  if (!types[ext] || !file.type.startsWith('image/')) return NextResponse.json({ error: 'Use PNG, JPEG or WebP.' }, { status: 415 });
  const filename = `category-${id}${ext}`;
  await mkdir(thumbnailsFolder, { recursive: true });
  await writeFile(path.join(thumbnailsFolder, filename), Buffer.from(await file.arrayBuffer()));
  setProjectGroupThumbnail(id, filename);
  return NextResponse.json({ filename });
}
