import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getProject } from '@/lib/projects';
export const runtime = 'nodejs';
const types: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' };
export async function GET(_request: NextRequest, { params }: { params: Promise<{ projectId: string; filename: string }> }) {
  const { projectId, filename } = await params;
  const project = getProject(projectId);
  const extension = path.extname(filename).toLowerCase();
  if (!project || !types[extension] || path.basename(filename) !== filename) return NextResponse.json({ error: 'Media not found.' }, { status: 404 });
  try { return new NextResponse(await readFile(path.join(project.folderPath, 'Images', filename)), { headers: { 'Content-Type': types[extension], 'Cache-Control': 'no-store' } }); }
  catch { return NextResponse.json({ error: 'Media not found.' }, { status: 404 }); }
}
