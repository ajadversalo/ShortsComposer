import { NextResponse } from 'next/server';
import { spawn } from 'node:child_process';
import { getProject } from '@/lib/projects';
export const runtime = 'nodejs';
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  try {
    const child = spawn('explorer.exe', [project.folderPath], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: 'Could not open the project folder.' }, { status: 500 }); }
}
