import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export type Project = { id: string; name: string; folderPath: string; createdAt: string; thumbnailFilename?: string | null };
const root = path.join(process.cwd(), 'Projects');
const dbPath = path.join(process.cwd(), 'data', 'projects.sqlite');
let db: DatabaseSync | undefined;

function database() {
  if (!db) {
    db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, folder_path TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, script TEXT NOT NULL DEFAULT "", narration_filename TEXT, srt_filename TEXT, thumbnail_filename TEXT, transition TEXT NOT NULL DEFAULT "cut"); CREATE TABLE IF NOT EXISTS scenes (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, position INTEGER NOT NULL, image TEXT NOT NULL, start_phrase TEXT NOT NULL, include_caption INTEGER NOT NULL DEFAULT 1, motion_type TEXT NOT NULL DEFAULT "none", start_scale REAL NOT NULL DEFAULT 1, end_scale REAL NOT NULL DEFAULT 1.4, focus_x REAL NOT NULL DEFAULT 0.5, focus_y REAL NOT NULL DEFAULT 0.5, transition_type TEXT, transition_duration REAL);');
    try { db.exec('ALTER TABLE projects ADD COLUMN script TEXT NOT NULL DEFAULT ""'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN narration_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN srt_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN thumbnail_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN transition TEXT NOT NULL DEFAULT "cut"'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN include_caption INTEGER NOT NULL DEFAULT 1'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN motion_type TEXT NOT NULL DEFAULT "none"'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN start_scale REAL NOT NULL DEFAULT 1'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN end_scale REAL NOT NULL DEFAULT 1.4'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN focus_x REAL NOT NULL DEFAULT 0.5'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN focus_y REAL NOT NULL DEFAULT 0.5'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN transition_type TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN transition_duration REAL'); } catch { /* already migrated */ }
    db.exec('PRAGMA foreign_keys = ON');
  }
  return db;
}

export async function listProjects(): Promise<Project[]> {
  await mkdir(path.dirname(dbPath), { recursive: true });
  return database().prepare('SELECT id, name, folder_path AS folderPath, created_at AS createdAt, thumbnail_filename AS thumbnailFilename FROM projects ORDER BY created_at DESC').all() as unknown as Project[];
}

export function getThumbnail(id: string) { return (database().prepare('SELECT thumbnail_filename AS filename FROM projects WHERE id = ?').get(id) as { filename: string | null } | undefined)?.filename ?? null; }
export function setThumbnail(id: string, filename: string) { database().prepare('UPDATE projects SET thumbnail_filename = ? WHERE id = ?').run(filename, id); }
export function getTransition(id: string): string { return (database().prepare('SELECT transition FROM projects WHERE id = ?').get(id) as { transition: string } | undefined)?.transition ?? 'cut'; }
export function setTransition(id: string, transition: string) {
  const allowed = new Set(['cut', 'crossfade', 'dissolve', 'wipeleft', 'wiperight', 'slideleft', 'slideright', 'circleopen']);
  if (allowed.has(transition)) database().prepare('UPDATE projects SET transition = ? WHERE id = ?').run(transition, id);
}

export async function createProject(nameInput: string): Promise<Project> {
  const name = nameInput.trim();
  if (!name || name.length > 80 || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name)) throw new Error('Use a project name of 1–80 characters without filesystem reserved characters.');
  await mkdir(path.dirname(dbPath), { recursive: true });
  await mkdir(root, { recursive: true });
  const folderPath = path.join(root, name);
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const dirs = ['Images', 'Audio', 'Script', 'SRT', 'Thumbnail'];
  const { mkdir: makeDir } = await import('node:fs/promises');
  try {
    await makeDir(folderPath);
    await Promise.all(dirs.map((dir) => makeDir(path.join(folderPath, dir))));
    database().prepare('INSERT INTO projects (id, name, folder_path, created_at) VALUES (?, ?, ?, ?)').run(id, name, folderPath, createdAt);
    return { id, name, folderPath, createdAt };
  } catch (error) {
    throw new Error(error instanceof Error && 'code' in error && error.code === 'EEXIST' ? 'A project with that folder name already exists.' : 'Could not create the project folders.');
  }
}

export function getProject(id: string): Project | undefined {
  return database().prepare('SELECT id, name, folder_path AS folderPath, created_at AS createdAt FROM projects WHERE id = ?').get(id) as Project | undefined;
}

export function getScenes(projectId: string) {
  return database().prepare('SELECT id, image, start_phrase AS startPhrase, include_caption AS includeCaption, motion_type AS motionType, start_scale AS startScale, end_scale AS endScale, focus_x AS focusX, focus_y AS focusY, transition_type AS transitionType, transition_duration AS transitionDuration FROM scenes WHERE project_id = ? ORDER BY position').all(projectId).map((scene) => { const item = scene as { id: string; image: string; startPhrase: string; includeCaption: number; motionType: string; startScale: number; endScale: number; focusX: number; focusY: number; transitionType?: string; transitionDuration?: number }; return { id: item.id, image: item.image, startPhrase: item.startPhrase, includeCaption: item.includeCaption !== 0, motion: { type: item.motionType === 'zoom-in' || item.motionType === 'zoom-out' ? item.motionType : 'none', startScale: item.startScale, endScale: item.endScale, focusX: item.focusX, focusY: item.focusY }, transition: item.transitionType || undefined, transitionDuration: item.transitionDuration ?? undefined }; });
}

export function saveScenes(projectId: string, scenes: { id: string; image: string; startPhrase: string; includeCaption?: boolean; motion?: { type?: string; startScale?: number; endScale?: number; focusX?: number; focusY?: number }; transition?: string; transitionDuration?: number }[]) {
  const databaseInstance = database();
  databaseInstance.prepare('DELETE FROM scenes WHERE project_id = ?').run(projectId);
  const insert = databaseInstance.prepare('INSERT INTO scenes (id, project_id, position, image, start_phrase, include_caption, motion_type, start_scale, end_scale, focus_x, focus_y, transition_type, transition_duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  scenes.forEach((scene, position) => { const motion = scene.motion ?? {}; insert.run(scene.id, projectId, position, scene.image, scene.startPhrase, scene.includeCaption === false ? 0 : 1, motion.type === 'zoom-in' || motion.type === 'zoom-out' ? motion.type : 'none', Math.min(3, Math.max(1, motion.startScale ?? 1)), Math.min(3, Math.max(1, motion.endScale ?? 1.4)), Math.min(1, Math.max(0, motion.focusX ?? 0.5)), Math.min(1, Math.max(0, motion.focusY ?? 0.5)), scene.transition ?? null, scene.transitionDuration ?? null); });
}

export function getScript(projectId: string): string {
  return (database().prepare('SELECT script FROM projects WHERE id = ?').get(projectId) as { script: string } | undefined)?.script ?? '';
}

export function saveScript(projectId: string, script: string) {
  database().prepare('UPDATE projects SET script = ? WHERE id = ?').run(script, projectId);
}

export function getNarration(projectId: string): string | null {
  return (database().prepare('SELECT narration_filename FROM projects WHERE id = ?').get(projectId) as { narration_filename: string | null } | undefined)?.narration_filename ?? null;
}

export function setNarration(projectId: string, filename: string) {
  database().prepare('UPDATE projects SET narration_filename = ? WHERE id = ?').run(filename, projectId);
}

export function getSrt(projectId: string): string | null {
  return (database().prepare('SELECT srt_filename FROM projects WHERE id = ?').get(projectId) as { srt_filename: string | null } | undefined)?.srt_filename ?? null;
}

export function setSrt(projectId: string, filename: string) {
  database().prepare('UPDATE projects SET srt_filename = ? WHERE id = ?').run(filename, projectId);
}
