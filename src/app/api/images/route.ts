import { NextRequest, NextResponse } from 'next/server';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getProject } from '@/lib/projects';

export const runtime = 'nodejs';
const allowed = new Set(['.png', '.jpg', '.jpeg', '.webp', '.mp4', '.webm', '.mov']);
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const videoExtensions = new Set(['.mp4', '.webm', '.mov']);

async function imageFolder(projectId: string) {
  const project = getProject(projectId);
  if (!project) return undefined;
  const target = path.resolve(project.folderPath, 'Images');
  if (!target.startsWith(`${path.resolve(project.folderPath)}${path.sep}`)) return undefined;
  await mkdir(target, { recursive: true });
  return target;
}

export async function GET(request: NextRequest) {
  const projectId = request.nextUrl.searchParams.get('projectId');
  const target = projectId ? await imageFolder(projectId) : undefined;
  if (!target) return NextResponse.json({ error: 'Choose a valid project.' }, { status: 400 });
  const filename = request.nextUrl.searchParams.get('filename');
  if (filename) {
    const extension = path.extname(filename).toLowerCase();
    if (!allowed.has(extension) || path.basename(filename) !== filename) return NextResponse.json({ error: 'Media not found.' }, { status: 404 });
    try {
      const contentType = extension === '.png' ? 'image/png' : extension === '.webp' ? 'image/webp' : extension === '.mp4' ? 'video/mp4' : extension === '.webm' ? 'video/webm' : extension === '.mov' ? 'video/quicktime' : 'image/jpeg';
      return new NextResponse(await readFile(path.join(target, filename)), { headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store' } });
    } catch { return NextResponse.json({ error: 'Image not found.' }, { status: 404 }); }
  }
  const files = (await readdir(target, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && allowed.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  return NextResponse.json(files);
}

export async function POST(request: NextRequest) {
  const data = await request.formData();
  const projectId = data.get('projectId');
  const target = typeof projectId === 'string' ? await imageFolder(projectId) : undefined;
  if (!target) return NextResponse.json({ error: 'Choose a valid project.' }, { status: 400 });
  const file = data.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose an image or video file.' }, { status: 400 });
  const extension = path.extname(file.name).toLowerCase();
  const isImage = imageExtensions.has(extension) && file.type.startsWith('image/');
  const isVideo = videoExtensions.has(extension) && (file.type.startsWith('video/') || extension === '.mov');
  if (!isImage && !isVideo) return NextResponse.json({ error: 'Only PNG, JPEG, WebP, MP4, WebM and MOV files are supported.' }, { status: 415 });
  const filename = path.basename(file.name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  if (!filename) return NextResponse.json({ error: 'The filename is not valid.' }, { status: 400 });
  await writeFile(path.join(target, filename), Buffer.from(await file.arrayBuffer()));
  return NextResponse.json({ filename, previewUrl: `/api/images?projectId=${encodeURIComponent(String(projectId))}&filename=${encodeURIComponent(filename)}` });
}

export async function DELETE(request: NextRequest) {
  const projectId = request.nextUrl.searchParams.get('projectId');
  const filename = request.nextUrl.searchParams.get('filename');
  const target = projectId ? await imageFolder(projectId) : undefined;
  if (!target || !filename || path.basename(filename) !== filename || !allowed.has(path.extname(filename).toLowerCase())) return NextResponse.json({ error: 'Choose a valid project media file.' }, { status: 400 });
  try { await unlink(path.join(target, filename)); return NextResponse.json({ ok: true }); }
  catch { return NextResponse.json({ error: 'Media could not be deleted.' }, { status: 404 }); }
}
