import { NextRequest, NextResponse } from 'next/server';
import { getProject, getScenes, getScript, getTimingMode, getTransition, saveScenes, saveScript, setTimingMode, setTransition } from '@/lib/projects';
export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string }> };
export async function GET(_request: NextRequest, { params }: Context) {
  const { id } = await params;
  if (!getProject(id)) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  return NextResponse.json({ scenes: getScenes(id), script: getScript(id), transition: getTransition(id), timingMode: getTimingMode(id) });
}
export async function PUT(request: NextRequest, { params }: Context) {
  const { id } = await params;
  if (!getProject(id)) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const body = await request.json();
  if (!Array.isArray(body.scenes) || body.scenes.some((scene: unknown) => !scene || typeof scene !== 'object' || typeof (scene as Record<string, unknown>).id !== 'string' || typeof (scene as Record<string, unknown>).image !== 'string' || typeof (scene as Record<string, unknown>).startPhrase !== 'string' || ('includeCaption' in (scene as Record<string, unknown>) && typeof (scene as Record<string, unknown>).includeCaption !== 'boolean') || ('zoom' in (scene as Record<string, unknown>) && typeof (scene as Record<string, unknown>).zoom !== 'boolean') || ('duration' in (scene as Record<string, unknown>) && (typeof (scene as Record<string, unknown>).duration !== 'number' || !Number.isFinite((scene as Record<string, number>).duration) || (scene as Record<string, number>).duration < 1 || (scene as Record<string, number>).duration > 120)))) return NextResponse.json({ error: 'Invalid scenes.' }, { status: 400 });
  if (body.timingMode !== undefined && body.timingMode !== 'narration' && body.timingMode !== 'music' && body.timingMode !== 'narration-music') return NextResponse.json({ error: 'Invalid timing mode.' }, { status: 400 });
  saveScenes(id, body.scenes);
  if (typeof body.script === 'string') saveScript(id, body.script);
  if (typeof body.transition === 'string') setTransition(id, body.transition);
  if (body.timingMode) setTimingMode(id, body.timingMode);
  return NextResponse.json({ ok: true });
}
