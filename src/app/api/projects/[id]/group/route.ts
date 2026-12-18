import { NextRequest, NextResponse } from 'next/server';
import { assignProjectToGroup } from '@/lib/projects';
export const runtime = 'nodejs';
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await request.json();
    if (body.groupId !== null && typeof body.groupId !== 'string') return NextResponse.json({ error: 'Choose a valid group.' }, { status: 400 });
    assignProjectToGroup(id, body.groupId);
    return NextResponse.json({ ok: true });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not move project.' }, { status: 400 }); }
}