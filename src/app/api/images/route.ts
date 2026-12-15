import { NextRequest, NextResponse } from 'next/server';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const runtime = 'nodejs';
const folder = path.join(process.cwd(), 'public', 'images');
const allowed = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export async function GET() {
  await mkdir(folder, { recursive: true });
  const files = (await readdir(folder, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && allowed.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name);
  return NextResponse.json(files);
}

export async function POST(request: NextRequest) {
  const data = await request.formData();
  const file = data.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose an image file.' }, { status: 400 });
  const extension = path.extname(file.name).toLowerCase();
  if (!allowed.has(extension) || !file.type.startsWith('image/')) return NextResponse.json({ error: 'Only PNG, JPEG and WebP images are supported.' }, { status: 415 });
  const filename = path.basename(file.name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  if (!filename) return NextResponse.json({ error: 'The filename is not valid.' }, { status: 400 });
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, filename), Buffer.from(await file.arrayBuffer()));
  return NextResponse.json({ filename, previewUrl: `/images/${encodeURIComponent(filename)}` });
}
