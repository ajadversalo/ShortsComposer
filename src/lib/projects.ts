import { DatabaseSync } from 'node:sqlite';
import { cp, lstat, mkdir, rm, stat } from 'node:fs/promises';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_SUBTITLE_STYLE, isSubtitleStyle, type SubtitleStyle } from '../types/subtitleStyle.ts';

export type Project = { id: string; name: string; folderPath: string; createdAt: string; modifiedAt?: string; thumbnailFilename?: string | null; groupId?: string | null };
export type ProjectGroup = { id: string; name: string; thumbnailFilename?: string | null };
const root = path.join(process.cwd(), 'Projects');
const dbPath = path.join(process.cwd(), 'data', 'projects.sqlite');
let db: DatabaseSync | undefined;

function database() {
  if (!db) {
    mkdirSync(path.dirname(dbPath), { recursive: true });
    db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, folder_path TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, script TEXT NOT NULL DEFAULT "", narration_filename TEXT, srt_filename TEXT, thumbnail_filename TEXT, transition TEXT NOT NULL DEFAULT "cut", outro_image_filename TEXT, outro_audio_filename TEXT, outro_gap_duration REAL NOT NULL DEFAULT 1, outro_duration REAL, outro_video_filename TEXT); CREATE TABLE IF NOT EXISTS project_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS scenes (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, position INTEGER NOT NULL, image TEXT NOT NULL, start_phrase TEXT NOT NULL, include_caption INTEGER NOT NULL DEFAULT 1, motion_type TEXT NOT NULL DEFAULT "none", start_scale REAL NOT NULL DEFAULT 1, end_scale REAL NOT NULL DEFAULT 1.4, focus_x REAL NOT NULL DEFAULT 0.5, focus_y REAL NOT NULL DEFAULT 0.5, transition_type TEXT, transition_duration REAL, subtle_zoom INTEGER NOT NULL DEFAULT 0, zoom_direction TEXT NOT NULL DEFAULT "center");');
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
    try { db.exec("ALTER TABLE projects ADD COLUMN timing_mode TEXT NOT NULL DEFAULT 'narration'"); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN duration REAL NOT NULL DEFAULT 3'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN subtle_zoom INTEGER NOT NULL DEFAULT 0'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE scenes ADD COLUMN zoom_direction TEXT NOT NULL DEFAULT "center"'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN music_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN music_original_filename TEXT'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN music_start REAL NOT NULL DEFAULT 0'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN music_volume REAL NOT NULL DEFAULT 0.24'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN audio_fade_out INTEGER NOT NULL DEFAULT 1'); } catch { /* already migrated */ }
    try { db.exec('ALTER TABLE projects ADD COLUMN subtitle_style_json TEXT'); } catch { /* already migrated */ }
    db.exec('PRAGMA foreign_keys = ON');
  }
  return db;
}

export async function listProjects(): Promise<Project[]> {
  await mkdir(path.dirname(dbPath), { recursive: true });
  const projects = database().prepare('SELECT id, name, folder_path AS folderPath, created_at AS createdAt, group_id AS groupId FROM projects ORDER BY created_at DESC').all() as unknown as Project[];
  return Promise.all(projects.map(async project => ({
    ...project,
    modifiedAt: await stat(project.folderPath).then(result => result.mtime.toISOString()).catch(() => project.createdAt),
    thumbnailFilename: getThumbnail(project.id),
  })));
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

const thumbnailImage = /\.(?:jpe?g|png|webp|gif|bmp|avif|svg)$/i;

function firstThumbnail(folder: string): string | null {
  try {
    const image = readdirSync(folder, { withFileTypes: true })
      .filter(entry => entry.isFile() && thumbnailImage.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))[0];
    return image ? path.join(folder, image.name) : null;
  } catch { return null; }
}

export function getThumbnailPath(project: Pick<Project, 'name' | 'folderPath'>): string | null {
  const sourceRoot = process.env.SHORTS_SOURCE_ROOT ?? (process.platform === 'win32' ? 'D:\\Social Media\\Crime Minute' : '');
  const sourceFolder = sourceRoot ? path.join(sourceRoot, project.name) : null;
  if (sourceFolder && existsSync(sourceFolder)) return firstThumbnail(path.join(sourceFolder, 'thumbnail'));
  return firstThumbnail(path.join(project.folderPath, 'thumbnail'))
    ?? firstThumbnail(path.join(project.folderPath, 'Thumbnail'));
}

export function getThumbnail(id: string): string | null {
  const project = database().prepare('SELECT name, folder_path AS folderPath FROM projects WHERE id = ?').get(id) as Pick<Project, 'name' | 'folderPath'> | undefined;
  const file = project ? getThumbnailPath(project) : null;
  return file ? path.basename(file) : null;
}
export function getTransition(id: string): string { return (database().prepare('SELECT transition FROM projects WHERE id = ?').get(id) as { transition: string } | undefined)?.transition ?? 'cut'; }
export type TimingMode = 'narration' | 'music' | 'narration-music';
export function getTimingMode(id: string): TimingMode {
  const mode = (database().prepare('SELECT timing_mode AS mode FROM projects WHERE id = ?').get(id) as { mode?: string } | undefined)?.mode;
  return mode === 'music' || mode === 'narration-music' ? mode : 'narration';
}
export function getMusic(id: string): string | null {
  return (database().prepare('SELECT music_filename AS filename FROM projects WHERE id = ?').get(id) as { filename: string | null } | undefined)?.filename ?? null;
}
export function setMusic(id: string, filename: string | null) {
  database().prepare('UPDATE projects SET music_filename = ? WHERE id = ?').run(filename, id);
}
export function getMusicDisplayName(id: string): string | null {
  return (database().prepare('SELECT COALESCE(music_original_filename, music_filename) AS filename FROM projects WHERE id = ?').get(id) as { filename: string | null } | undefined)?.filename ?? null;
}
export function setMusicDisplayName(id: string, filename: string | null) {
  database().prepare('UPDATE projects SET music_original_filename = ? WHERE id = ?').run(filename, id);
}
export function getMusicSettings(id: string): { start: number; volume: number; fadeOut: boolean } {
  const row = database().prepare('SELECT music_start AS start, music_volume AS volume, audio_fade_out AS fadeOut FROM projects WHERE id = ?').get(id) as { start?: number; volume?: number; fadeOut?: number } | undefined;
  return { start: Number.isFinite(row?.start) ? Math.max(0, row!.start!) : 0, volume: Number.isFinite(row?.volume) ? Math.min(1, Math.max(0, row!.volume!)) : 0.24, fadeOut: row?.fadeOut !== 0 };
}
export function setMusicSettings(id: string, start: number, volume: number, fadeOut: boolean) {
  database().prepare('UPDATE projects SET music_start = ?, music_volume = ?, audio_fade_out = ? WHERE id = ?').run(Math.max(0, start), Math.min(1, Math.max(0, volume)), fadeOut ? 1 : 0, id);
}
export function setTimingMode(id: string, mode: TimingMode) {
  database().prepare('UPDATE projects SET timing_mode = ? WHERE id = ?').run(mode, id);
}
export function getSubtitleStyle(id: string): SubtitleStyle {
  const value = (database().prepare('SELECT subtitle_style_json AS style FROM projects WHERE id = ?').get(id) as { style: string | null } | undefined)?.style;
  if (!value) return { ...DEFAULT_SUBTITLE_STYLE };
  try {
    const parsed: unknown = JSON.parse(value);
    return isSubtitleStyle(parsed) ? parsed : { ...DEFAULT_SUBTITLE_STYLE };
  } catch {
    return { ...DEFAULT_SUBTITLE_STYLE };
  }
}
export function saveSubtitleStyle(id: string, style: SubtitleStyle) {
  database().prepare('UPDATE projects SET subtitle_style_json = ? WHERE id = ?').run(JSON.stringify(style), id);
}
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
  const existing = database().prepare('SELECT id, name, folder_path AS folderPath, created_at AS createdAt, group_id AS groupId FROM projects WHERE folder_path = ?').get(folderPath) as Project | undefined;
  if (existing) return existing;
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const dirs = ['Images', 'Audio', 'Script', 'SRT', 'Thumbnail'];
  const { mkdir: makeDir } = await import('node:fs/promises');
  try {
    const folderStats = await lstat(folderPath).catch(error => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
      throw error;
    });
    if (folderStats && !folderStats.isDirectory()) throw new Error('A file with that project name already exists.');
    await makeDir(folderPath, { recursive: true });
    await Promise.all(dirs.map((dir) => makeDir(path.join(folderPath, dir), { recursive: true })));
    database().prepare('INSERT INTO projects (id, name, folder_path, created_at) VALUES (?, ?, ?, ?)').run(id, name, folderPath, createdAt);
    return { id, name, folderPath, createdAt };
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Could not create the project folders.');
  }
}

export async function cloneProject(sourceId: string, name: string): Promise<Project> {
  const source = getProject(sourceId);
  if (!source) throw new Error('Source project not found.');
  const sourcePath = path.resolve(source.folderPath);
  const rootPath = path.resolve(root);
  if (path.dirname(sourcePath) !== rootPath) throw new Error('Source project is outside the app-managed project folder.');
  const destinationPath = path.resolve(path.join(root, name.trim()));
  const destinationExists = await lstat(destinationPath).then(() => true).catch(error => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  });
  if (destinationExists || database().prepare('SELECT id FROM projects WHERE folder_path = ?').get(destinationPath)) throw new Error('A project with that folder name already exists.');

  const clone = await createProject(name);
  const clonePath = path.resolve(clone.folderPath);
  if (path.dirname(clonePath) !== rootPath || clonePath === sourcePath) throw new Error('Clone destination is invalid.');
  try {
    await cp(sourcePath, clonePath, {
      recursive: true,
      force: true,
      filter: async (entry) => {
        const relative = path.relative(sourcePath, entry);
        if (relative && (relative.startsWith('..') || path.isAbsolute(relative) || relative.split(path.sep)[0] === 'Exports')) return false;
        const stats = await lstat(entry);
        return stats.isFile() || stats.isDirectory();
      },
    });

    const db = database();
    db.exec('BEGIN');
    try {
      const settings = db.prepare('SELECT * FROM projects WHERE id = ?').get(sourceId) as Record<string, string | number | null> | undefined;
      if (!settings) throw new Error('Source project no longer exists.');
      db.prepare(`UPDATE projects SET
        group_id = ?, script = ?, narration_filename = ?, srt_filename = ?,
        transition = ?, outro_image_filename = ?, outro_audio_filename = ?, outro_video_filename = ?,
        outro_gap_duration = ?, outro_duration = ?, timing_mode = ?, music_filename = ?, subtitle_style_json = ? WHERE id = ?`).run(
        settings.group_id, settings.script, settings.narration_filename, settings.srt_filename,
        settings.transition, settings.outro_image_filename,
        settings.outro_audio_filename, settings.outro_video_filename, settings.outro_gap_duration,
        settings.outro_duration, settings.timing_mode, settings.music_filename, settings.subtitle_style_json, clone.id,
      );
      const sourceScenes = db.prepare('SELECT image, start_phrase, include_caption, motion_type, start_scale, end_scale, focus_x, focus_y, transition_type, transition_duration, subtle_zoom, zoom_direction, duration FROM scenes WHERE project_id = ? ORDER BY position').all(sourceId) as Record<string, string | number | null>[];
      const insert = db.prepare('INSERT INTO scenes (id, project_id, position, image, start_phrase, include_caption, motion_type, start_scale, end_scale, focus_x, focus_y, transition_type, transition_duration, subtle_zoom, zoom_direction, duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      sourceScenes.forEach((scene, position) => insert.run(randomUUID(), clone.id, position, scene.image, scene.start_phrase, scene.include_caption, scene.motion_type, scene.start_scale, scene.end_scale, scene.focus_x, scene.focus_y, scene.transition_type, scene.transition_duration, scene.subtle_zoom, scene.zoom_direction ?? 'center', scene.duration));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { ...clone, groupId: source.groupId ?? null, thumbnailFilename: getThumbnail(clone.id) };
  } catch (error) {
    deleteProjectRecord(clone.id);
    await rm(clonePath, { recursive: true, force: true });
    throw error;
  }
}

export function getProject(id: string): Project | undefined {
  const project = database().prepare('SELECT id, name, folder_path AS folderPath, created_at AS createdAt, group_id AS groupId FROM projects WHERE id = ?').get(id) as Project | undefined;
  return project ? { ...project, thumbnailFilename: getThumbnail(id) } : undefined;
}

export function deleteProjectRecord(id: string): boolean {
  const result = database().prepare('DELETE FROM projects WHERE id = ?').run(id);
  return result.changes > 0;
}

export function getScenes(projectId: string) {
  return database().prepare('SELECT id, image, start_phrase AS startPhrase, include_caption AS includeCaption, subtle_zoom AS zoom, zoom_direction AS zoomDirection, duration FROM scenes WHERE project_id = ? ORDER BY position').all(projectId).map((scene) => { const item = scene as { id: string; image: string; startPhrase: string; includeCaption: number; zoom: number; zoomDirection?: string; duration: number }; const directions = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right']; return { id: item.id, image: item.image, startPhrase: item.startPhrase, includeCaption: item.includeCaption !== 0, zoom: item.zoom !== 0, zoomDirection: directions.includes(item.zoomDirection ?? '') ? item.zoomDirection : 'center', duration: item.duration }; });
}

export function saveScenes(projectId: string, scenes: { id: string; image: string; startPhrase: string; includeCaption?: boolean; zoom?: boolean; zoomDirection?: string; duration?: number }[]) {
  const databaseInstance = database();
  databaseInstance.prepare('DELETE FROM scenes WHERE project_id = ?').run(projectId);
  const insert = databaseInstance.prepare('INSERT INTO scenes (id, project_id, position, image, start_phrase, include_caption, motion_type, start_scale, end_scale, focus_x, focus_y, transition_type, transition_duration, subtle_zoom, zoom_direction, duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  scenes.forEach((scene, position) => { insert.run(scene.id, projectId, position, scene.image, scene.startPhrase, scene.includeCaption === false ? 0 : 1, 'none', 1, 1.4, 0.5, 0.5, null, null, scene.zoom === true ? 1 : 0, ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'].includes(scene.zoomDirection ?? '') ? scene.zoomDirection! : 'center', scene.duration ?? 3); });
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
