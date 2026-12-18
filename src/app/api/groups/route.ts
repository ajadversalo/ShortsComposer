import { NextRequest, NextResponse } from 'next/server';
import { createProjectGroup, deleteProjectGroup, listProjectGroups, renameProjectGroup } from '@/lib/projects';
export const runtime = 'nodejs';
export async function GET() { return NextResponse.json(listProjectGroups()); }
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (typeof body.name !== 'string') return NextResponse.json({ error: 'Group name is required.' }, { status: 400 });
    return NextResponse.json(createProjectGroup(body.name), { status: 201 });
  } catch (error) { return NextResponse.json({ error: error instanceof Error && error.message.includes('UNIQUE') ? 'A group with that name already exists.' : error instanceof Error ? error.message : 'Could not create group.' }, { status: 400 }); }
}
export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    if (typeof body.id !== 'string' || typeof body.name !== 'string') return NextResponse.json({ error: 'Group and name are required.' }, { status: 400 });
    renameProjectGroup(body.id, body.name);
    return NextResponse.json({ ok: true });
  } catch (error) { return NextResponse.json({ error: error instanceof Error && error.message.includes('UNIQUE') ? 'A group with that name already exists.' : error instanceof Error ? error.message : 'Could not rename group.' }, { status: 400 }); }
}
export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Group id is required.' }, { status: 400 });
    deleteProjectGroup(id);
    return NextResponse.json({ ok: true });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not delete group.' }, { status: 400 }); }
}
