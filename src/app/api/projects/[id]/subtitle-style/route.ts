import { NextRequest, NextResponse } from 'next/server';
import { getProject, getSubtitleStyle, saveSubtitleStyle } from '@/lib/projects';
import { isSubtitleStyle } from '@/types/subtitleStyle';

export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  const { id } = await params;
  if (!getProject(id)) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  return NextResponse.json(getSubtitleStyle(id));
}

export async function PUT(request: NextRequest, { params }: Context) {
  const { id } = await params;
  if (!getProject(id)) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const style: unknown = await request.json().catch(() => null);
  if (!isSubtitleStyle(style)) return NextResponse.json({ error: 'Invalid subtitle style settings.' }, { status: 400 });
  saveSubtitleStyle(id, style);
  return NextResponse.json({ ok: true });
}
