import { NextRequest, NextResponse } from 'next/server';
import { createProject, listProjects } from '@/lib/projects';
export const runtime = 'nodejs';
export async function GET() { return NextResponse.json(await listProjects(), { headers: { 'Cache-Control': 'no-store' } }); }
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (typeof body.name !== 'string') return NextResponse.json({ error: 'Project name is required.' }, { status: 400 });
    return NextResponse.json(await createProject(body.name), { status: 201 });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not create project.' }, { status: 400 }); }
}
