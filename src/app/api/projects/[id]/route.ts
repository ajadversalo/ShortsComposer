import { NextRequest, NextResponse } from 'next/server';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { deleteProjectRecord, getProject } from '@/lib/projects';

export const runtime = 'nodejs';

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });

  // Always delete the app-managed project folder, never the user-selected source path.
  const projectsRoot = path.resolve(process.cwd(), 'Projects');
  const defaultProjectPath = path.resolve(projectsRoot, project.name);
  const relativePath = path.relative(projectsRoot, defaultProjectPath);
  if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    return NextResponse.json({ error: 'The default project folder path is invalid.' }, { status: 400 });
  }

  try {
    await rm(defaultProjectPath, { recursive: true, force: true });
    if (!deleteProjectRecord(id)) return NextResponse.json({ error: 'Project record could not be deleted.' }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Could not delete the project folder.' }, { status: 500 });
  }
}
