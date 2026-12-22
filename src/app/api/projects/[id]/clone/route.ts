import { NextRequest, NextResponse } from 'next/server';
import { cloneProject } from '@/lib/projects';

export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await request.json();
    if (typeof body.name !== 'string') return NextResponse.json({ error: 'New project name is required.' }, { status: 400 });
    return NextResponse.json(await cloneProject(id, body.name), { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not clone project.' }, { status: 400 });
  }
}
