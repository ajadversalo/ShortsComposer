import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export type Project = { id: string; name: string; folderPath: string; createdAt: string; thumbnailFilename?: string | null; groupId?: string | null };
export type ProjectGroup = { id: string; name: string; thumbnailFilename?: string | null };
const root = path.join(process.cwd(), 'Projects');
const dbPath = path.join(process.cwd(), 'data', 'projects.sqlite');
let db: DatabaseSync | undefined;

function database() {
  if (!db) {
    mkdirSync(path.dirname(dbPath), { recursive: true });
    db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, folder_path TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, script TEXT NOT NULL DEFAULT "", narration_filename TEXT, srt_filename TEXT, thumbnail_filename TEXT, transition TEXT NOT NULL DEFAULT "cut", outro_image_filename TEXT, outro_audio_filename TEXT, outro_gap_duration REAL NOT NULL DEFAULT 1, outro_duration REAL, outro_video_filename TEXT); CREATE TABLE IF NOT EXISTS project_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS scenes (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, position INTEGER NOT NULL, image TEXT NOT NULL, start_phrase TEXT NOT NULL, include_caption INTEGER NOT NULL DEFAULT 1, motion_type TEXT NOT NULL DEFAULT "none", start_scale REAL NOT NULL DEFAULT 1, end_scale REAL NOT NULL DEFAULT 1.4, focus_x REAL NOT NULL DEFAULT 0.5, focus_y REAL NOT NULL DEFAULT 0.5, transition_type TEXT, transition_duration REAL);');
    try { db.exec("ALTER TABLE projects ADD COLUMN group_id TEXT REFERENCES project_groups(id) ON DELETE SET NULL"); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE project_groups ADD COLUMN thumbnail_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN script TEXT NOT NULL DEFAULT ""'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN narration_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN srt_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN thumbnail_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN transition TEXT NOT NULL DEFAULT "cut"'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN outro_image_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN outro_audio_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN outro_gap_duration REAL NOT NULL DEFAULT 1'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN outro_duration REAL'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN outro_video_filename TEXT'); } catch { /* already migrated */ }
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
  return database().prepare('SELECT id, name, folder_path AS folderPath, created_at AS createdAt, thumbnail_filename AS thumbnailFilename, group_id AS groupId FROM projects ORDER BY created_at DESC').all() as unknown as Project[];
}

export function listProjectGroups(): ProjectGroup[] {
  return database().prepare('SELECT id, name, thumbnail_filename AS thumbnailFilename FROM project_groups ORDER BY name COLLATE NOCASE').all() as unknown as ProjectGroup[];
}
export function createProjectGroup(input: string): ProjectGroup {
  const name = input.trim();
  if (!name || name.length > 60) throw new Error('Group names must be between 1 and 60 characters.');
  const id = randomUUID();
  database().prepare('INSERT INTO project_groups (id, name, created_at) VALUES (?, ?, ?)').run(id, name, new Date().toISOString());
  return { id, name };
}
export function renameProjectGroup(id: string, input: string) {
  const name = input.trim();
  if (!name || name.length > 60) throw new Error('Group names must be between 1 and 60 characters.');
  const result = database().prepare('UPDATE project_groups SET name = ? WHERE id = ?').run(name, id);
  if (!result.changes) throw new Error('Group not found.');
}
export function deleteProjectGroup(id: string) {
  const result = database().prepare('DELETE FROM project_groups WHERE id = ?').run(id);
  if (!result.changes) throw new Error('Group not found.');
}
export function setProjectGroupThumbnail(id: string, filename: string) {
  const result = database().prepare('UPDATE project_groups SET thumbnail_filename = ? WHERE id = ?').run(filename, id);
  if (!result.changes) throw new Error('Category not found.');
}
export function getProjectGroupThumbnail(id: string): string | null {
  return (database().prepare('SELECT thumbnail_filename AS filename FROM project_groups WHERE id = ?').get(id) as { filename: string | null } | undefined)?.filename ?? null;
}
export function assignProjectToGroup(projectId: string, groupId: string | null) {
  const databaseInstance = database();
  if (groupId && !databaseInstance.prepare('SELECT id FROM project_groups WHERE id = ?').get(groupId)) throw new Error('Group not found.');
  const result = databaseInstance.prepare('UPDATE projects SET group_id = ? WHERE id = ?').run(groupId, projectId);
  if (!result.changes) throw new Error('Project not found.');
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

export function deleteProjectRecord(id: string): boolean {
  const result = database().prepare('DELETE FROM projects WHERE id = ?').run(id);
  return result.changes > 0;
}

export function getScenes(projectId: string) {
  return database().prepare('SELECT id, image, start_phrase AS startPhrase, include_caption AS includeCaption FROM scenes WHERE project_id = ? ORDER BY position').all(projectId).map((scene) => { const item = scene as { id: string; image: string; startPhrase: string; includeCaption: number }; return { id: item.id, image: item.image, startPhrase: item.startPhrase, includeCaption: item.includeCaption !== 0 }; });
}

export function saveScenes(projectId: string, scenes: { id: string; image: string; startPhrase: string; includeCaption?: boolean }[]) {
  const databaseInstance = database();
  databaseInstance.prepare('DELETE FROM scenes WHERE project_id = ?').run(projectId);
  const insert = databaseInstance.prepare('INSERT INTO scenes (id, project_id, position, image, start_phrase, include_caption, motion_type, start_scale, end_scale, focus_x, focus_y, transition_type, transition_duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  scenes.forEach((scene, position) => { insert.run(scene.id, projectId, position, scene.image, scene.startPhrase, scene.includeCaption === false ? 0 : 1, 'none', 1, 1.4, 0.5, 0.5, null, null); });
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

export type ProjectOutro = { imageFilename: string | null; audioFilename: string | null; videoFilename: string | null; gapDuration: number; duration: number | null };
export function getOutro(projectId: string): ProjectOutro {
  const row = database().prepare('SELECT outro_image_filename AS imageFilename, outro_audio_filename AS audioFilename, outro_video_filename AS videoFilename, outro_gap_duration AS gapDuration, outro_duration AS duration FROM projects WHERE id = ?').get(projectId) as ProjectOutro | undefined;
  return row ?? { imageFilename: null, audioFilename: null, videoFilename: null, gapDuration: 1, duration: null };
}
export function setOutro(projectId: string, outro: ProjectOutro) {
  database().prepare('UPDATE projects SET outro_image_filename = ?, outro_audio_filename = ?, outro_video_filename = ?, outro_gap_duration = ?, outro_duration = ? WHERE id = ?').run(outro.imageFilename, outro.audioFilename, outro.videoFilename, outro.gapDuration, outro.duration, projectId);
}

export function setSrt(projectId: string, filename: string) {
  database().prepare('UPDATE projects SET srt_filename = ? WHERE id = ?').run(filename, projectId);
}
