'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import { Button, Checkbox, Collapse, Input, InputNumber, message, Modal, Popconfirm, Popover, Progress, Select, Slider } from 'antd';
import { AppstoreOutlined, AudioOutlined, CheckCircleOutlined, CopyOutlined, DashboardOutlined, DeleteOutlined, DownOutlined, DownloadOutlined, FileAddOutlined, FolderOpenOutlined, HomeOutlined, LeftOutlined, MoonOutlined, PlusOutlined, ReloadOutlined, RightOutlined, SaveOutlined, SettingOutlined, SunOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { DndContext, DragOverlay, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, horizontalListSortingStrategy, rectSortingStrategy, verticalListSortingStrategy } from '@dnd-kit/sortable';
import ImageLibrary from './ImageLibrary';
import SceneRow from './SceneRow';
import { exportMappings, parseMappings } from '@/lib/jsonUtils';
import { validateScenes } from '@/lib/validation';
import type { EditorScene, ImageAsset } from '@/types/scene';
import type { Project, ProjectGroup } from '@/lib/projects';
import { DEFAULT_SUBTITLE_STYLE, isSubtitleStyle, type SubtitleStyle } from '@/types/subtitleStyle';

const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
function formatElapsedTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}
function playExportCompleteDing() {
  if (typeof window === 'undefined') return;
  const AudioContextConstructor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor) return;
  const context = new AudioContextConstructor();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const now = context.currentTime;
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(880, now);
  oscillator.frequency.exponentialRampToValueAtTime(1320, now + 0.12);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.12, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
  oscillator.connect(gain).connect(context.destination);
  void context.resume();
  oscillator.start(now);
  oscillator.stop(now + 0.25);
  window.setTimeout(() => { void context.close(); }, 350);
}
function srtPhrases(value: string): string[] {
  return value.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/).flatMap(block => {
    const lines = block.split(/\r?\n/);
    const timeIndex = lines.findIndex(line => line.includes('-->'));
    if (timeIndex < 0) return [];
    const phrase = lines.slice(timeIndex + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    return phrase ? [phrase] : [];
  });
}
function parseNumberedScript(value: string): { image: string; startPhrase: string }[] {
  const scenes: { image: string; startPhrase: string }[] = [];
  let current: { image: string; startPhrase: string } | undefined;
  const finishScene = () => {
    if (current) scenes.push({ image: current.image, startPhrase: current.startPhrase.trim().replace(/\s+/g, ' ') });
  };
  for (const rawLine of value.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/\\\s*$/, '').trim();
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (numbered) {
      finishScene();
      current = { image: '', startPhrase: '' };
      const content = numbered[1].replace(/\*\*/g, '').trim();
      const image = content.match(/([^\s*\\]+\.(?:png|jpe?g|webp|mp4|webm|mov))/i)?.[1];
      if (image) {
        current.image = image;
        current.startPhrase = content.replace(image, '').replace(/\\/g, '').trim();
      } else {
        current.startPhrase = content.replace(/\\/g, '').trim();
      }
    } else if (current && line) {
      current.startPhrase += `${current.startPhrase ? ' ' : ''}${line.replace(/\*\*/g, '').replace(/\\/g, '').trim()}`;
    }
  }
  finishScene();
  if (!scenes.length) throw new Error('Paste a numbered script with image filenames and narration phrases.');
  const invalid = scenes.findIndex((scene, index) => !scene.image || (!scene.startPhrase && index !== scenes.length - 1));
  if (invalid >= 0) throw new Error(`Scene ${invalid + 1} needs both an image filename and a narration phrase.`);
  return scenes;
}
type FolderEntry = { kind: 'file' | 'directory'; name: string; getFile?: () => Promise<File>; values?: () => AsyncIterable<FolderEntry>; getDirectoryHandle?: (name: string) => Promise<FolderEntry>; getFileHandle?: (name: string, options: { create: boolean }) => Promise<{ getFile?: () => Promise<File>; createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }>; queryPermission?: (descriptor: { mode: 'readwrite' | 'read' }) => Promise<PermissionState>; requestPermission?: (descriptor: { mode: 'readwrite' | 'read' }) => Promise<PermissionState> };
type DirectoryPickerWindow = Window & { showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FolderEntry> };

function openSourceFolderDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('shorts-composer-source-folders', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('folders');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open saved source folders.'));
  });
}

async function saveSourceFolderHandle(projectId: string, handle: FolderEntry): Promise<void> {
  const db = await openSourceFolderDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('folders', 'readwrite');
    transaction.objectStore('folders').put(handle, projectId);
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onerror = () => { db.close(); reject(transaction.error ?? new Error('Could not save the source folder.')); };
    transaction.onabort = () => { db.close(); reject(transaction.error ?? new Error('Could not save the source folder.')); };
  });
}

async function loadSourceFolderHandle(projectId: string): Promise<FolderEntry | null> {
  const db = await openSourceFolderDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('folders', 'readonly');
    const request = transaction.objectStore('folders').get(projectId);
    request.onsuccess = () => { db.close(); resolve((request.result as FolderEntry | undefined) ?? null); };
    request.onerror = () => { db.close(); reject(request.error ?? new Error('Could not load the source folder.')); };
  });
}

async function readSourceThumbnail(directory: FolderEntry): Promise<string | null> {
  if (!directory.getDirectoryHandle) return null;
  let thumbnailDirectory: FolderEntry | null = null;
  for (const name of ['thumbnail', 'Thumbnail']) {
    try { thumbnailDirectory = await directory.getDirectoryHandle(name); break; } catch { /* try the next casing */ }
  }
  if (!thumbnailDirectory?.values) return null;
  for await (const entry of thumbnailDirectory.values()) {
    if (entry.kind !== 'file' || !entry.getFile) continue;
    const file = await entry.getFile();
    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(file.name)) return URL.createObjectURL(file);
  }
  return null;
}

export default function SceneBuilder() {
  const [scenes, setScenes] = useState<EditorScene[]>([{ id: 'scene-initial', image: '', startPhrase: '', includeCaption: true, zoom: false }]);
  const [transition, setTransition] = useState('cut');
  const [timingMode, setTimingMode] = useState<'narration' | 'music' | 'narration-music'>('narration');
  const [script, setScript] = useState('');
  const [proScriptInput, setProScriptInput] = useState('');
  const [scriptPanelOpen, setScriptPanelOpen] = useState(true);
  const [assetsPanelOpen, setAssetsPanelOpen] = useState(true);
  const [assets, setAssets] = useState<ImageAsset[]>([]);
  const [dragAsset, setDragAsset] = useState<ImageAsset | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [groups, setGroups] = useState<ProjectGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState('');
  const [groupDrafts, setGroupDrafts] = useState<Record<string, string>>({});
  const [managerDragProjectId, setManagerDragProjectId] = useState<string | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [projectName, setProjectName] = useState('');
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneSourceId, setCloneSourceId] = useState('');
  const [cloneName, setCloneName] = useState('');
  const [cloning, setCloning] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [photoReelOpen, setPhotoReelOpen] = useState(false);
  const [photoReelName, setPhotoReelName] = useState('Photo reel');
  const [photoReelCaption, setPhotoReelCaption] = useState('');
  const [photoReelFiles, setPhotoReelFiles] = useState<File[]>([]);
  const [photoReelDuration, setPhotoReelDuration] = useState(5);
  const [photoReelMusicFile, setPhotoReelMusicFile] = useState<File | null>(null);
  const [photoReelCreating, setPhotoReelCreating] = useState(false);
  const [categoryCreateOpen, setCategoryCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'home' | 'project-manager' | 'category-manager' | 'project' | 'builder' | 'composer' | 'composer-pro'>('home');
  const [exporting, setExporting] = useState(false);
  const [exportCompleted, setExportCompleted] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportElapsedSeconds, setExportElapsedSeconds] = useState(0);
  const [exportVideoUrl, setExportVideoUrl] = useState('');
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [narrationModalOpen, setNarrationModalOpen] = useState(false);
  const [narrationText, setNarrationText] = useState('');
  const [elevenVoices, setElevenVoices] = useState<{ id: string; name: string; labels: Record<string, string> }[]>([]);
  const [elevenVoiceId, setElevenVoiceId] = useState('');
  const [generatingNarration, setGeneratingNarration] = useState(false);
  const [subtitleStyleOpen, setSubtitleStyleOpen] = useState(false);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>({ ...DEFAULT_SUBTITLE_STYLE });
  const [subtitleStyleSaving, setSubtitleStyleSaving] = useState(false);
  const savedSubtitleStyle = useRef<SubtitleStyle>({ ...DEFAULT_SUBTITLE_STYLE });
  const [subtitleSampleText, setSubtitleSampleText] = useState('Your subtitle text');
  const [subtitleDragging, setSubtitleDragging] = useState(false);
  const [narrationFile, setNarrationFile] = useState('');
  const [musicFile, setMusicFile] = useState('');
  const [musicStart, setMusicStart] = useState(0);
  const [musicVolume, setMusicVolume] = useState(0.24);
  const [audioFadeOut, setAudioFadeOut] = useState(true);
  const savedMusicSettings = useRef({ start: 0, volume: 0.24, fadeOut: true });
  const [musicModalOpen, setMusicModalOpen] = useState(false);
  const [musicSettingsSaving, setMusicSettingsSaving] = useState(false);
  const [outroImage, setOutroImage] = useState('');
  const [outroAudioFile, setOutroAudioFile] = useState('');
  const [outroVideoFile, setOutroVideoFile] = useState('');
  const [outroGapDuration, setOutroGapDuration] = useState(1);
  const [outroDuration, setOutroDuration] = useState<number | null>(null);
  const [srtFile, setSrtFile] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const [transcriptionModalOpen, setTranscriptionModalOpen] = useState(false);
  const [transcriptionScript, setTranscriptionScript] = useState('');
  const [savedJsonFile, setSavedJsonFile] = useState('');
  const [importedJsonFile, setImportedJsonFile] = useState('');
  const [assetsInput, setAssetsInput] = useState<HTMLInputElement | null>(null);
  const [folderInput, setFolderInput] = useState<HTMLInputElement | null>(null);
  const [sourceFolder, setSourceFolder] = useState('');
  const [sourceDirectory, setSourceDirectory] = useState<FolderEntry | null>(null);
  const [sourceThumbnailUrls, setSourceThumbnailUrls] = useState<Record<string, string>>({});
  const [refreshingSource, setRefreshingSource] = useState(false);
  const [generatedScenes, setGeneratedScenes] = useState<EditorScene[] | null>(null);
  const [sceneLayout, setSceneLayout] = useState<'vertical' | 'horizontal' | 'thumbnails'>('vertical');
  const [previewVideoUrl, setPreviewVideoUrl] = useState('');
  const [renderingPreview, setRenderingPreview] = useState(false);
  const [previewProgress, setPreviewProgress] = useState(0);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [categoryView, setCategoryView] = useState<'cards' | 'list'>('list');
  const [categorySort, setCategorySort] = useState<'modified' | 'alphabetical'>('modified');
  const [homeProjectView, setHomeProjectView] = useState<'thumbnails' | 'list' | 'icons'>('thumbnails');
  const [homeProjectSort, setHomeProjectSort] = useState<'newest' | 'alphabetical' | 'modified'>('newest');
  const [darkMode, setDarkMode] = useState(false);
  const darkModeInitialized = useRef(false);
  const exportJobId = useRef<string | null>(null);
  const cancelRequested = useRef(false);
  const thumbnailInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const categoryThumbnailInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const outroAudioInput = useRef<HTMLInputElement>(null);
  const outroVideoInput = useRef<HTMLInputElement>(null);
  const outroImageInput = useRef<HTMLInputElement>(null);
  const loadedProjectId = useRef<string | null>(null);
  const selectedProjectId = useRef<string | null>(null);
  const [messageApi, contextHolder] = message.useMessage();
  useEffect(() => {
    setDarkMode(window.localStorage.getItem('shorts-composer:dark-mode') === 'true');
  }, []);
  useEffect(() => {
    if (!darkModeInitialized.current) {
      darkModeInitialized.current = true;
      return;
    }
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    window.localStorage.setItem('shorts-composer:dark-mode', String(darkMode));
  }, [darkMode]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const assetByFilename = useMemo(() => new Map(assets.map((asset) => [asset.filename, asset])), [assets]);
  const missingOnImport = useMemo(() => [...new Set(scenes.map((scene) => scene.image).filter((filename) => filename && !assetByFilename.has(filename)))], [scenes, assetByFilename]);
  const issues = useMemo(() => validateScenes(scenes, view === 'composer-pro'), [scenes, view]);
  const json = useMemo(() => exportMappings(scenes), [scenes]);
  const visibleProjects = useMemo(() => {
    const filtered = selectedGroupId === null ? [] : selectedGroupId === 'ungrouped' ? projects.filter(item => !item.groupId) : projects.filter(item => item.groupId === selectedGroupId);
    return [...filtered].sort((a, b) => {
      if (homeProjectSort === 'alphabetical') return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
      const aDate = Date.parse(homeProjectSort === 'modified' ? (a.modifiedAt ?? a.createdAt) : a.createdAt);
      const bDate = Date.parse(homeProjectSort === 'modified' ? (b.modifiedAt ?? b.createdAt) : b.createdAt);
      return bDate - aDate;
    });
  }, [projects, selectedGroupId, homeProjectSort]);
  const sortedCategoryGroups = useMemo(() => [...groups].sort((a, b) => {
    if (categorySort === 'alphabetical') return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
    const latestModified = (groupId: string) => projects.filter(item => item.groupId === groupId).reduce((latest, item) => Math.max(latest, Date.parse(item.modifiedAt ?? item.createdAt)), 0);
    return latestModified(b.id) - latestModified(a.id);
  }), [groups, projects, categorySort]);

  useEffect(() => {
    if (!exporting || exportCompleted) return;
    const startedAt = Date.now();
    setExportElapsedSeconds(0);
    const timer = window.setInterval(() => setExportElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, [exporting, exportCompleted]);

  useEffect(() => { void Promise.all([fetch('/api/projects').then(r => r.json()), fetch('/api/groups').then(r => r.json())]).then(([items, groupItems]: [Project[], ProjectGroup[]]) => { setProjects(items); setGroups(groupItems); if (items.length) setProject(items[0]); }).finally(() => setLoading(false)); }, []);
  useEffect(() => {
    let cancelled = false;
    void Promise.all(projects.map(async item => {
      const handle = await loadSourceFolderHandle(item.id).catch(() => null);
      const url = handle ? await readSourceThumbnail(handle).catch(() => null) : null;
      return [item.id, url] as const;
    })).then(results => {
      if (cancelled) return;
      setSourceThumbnailUrls(current => {
        const next = { ...current };
        results.forEach(([id, url]) => { if (url) next[id] = url; else delete next[id]; });
        return next;
      });
    });
    return () => { cancelled = true; };
  }, [projects]);
  useEffect(() => {
    for (const item of projects) {
      const url = sourceThumbnailUrls[item.id];
      if (!url) continue;
      const card = [...document.querySelectorAll<HTMLElement>('.project-card')].find(candidate => candidate.querySelector('h2')?.textContent === item.name);
      const media = card?.querySelector<HTMLElement>('.project-card-media');
      if (!media) continue;
      let image = media.querySelector<HTMLImageElement>('.project-thumbnail');
      if (!image) {
        media.querySelector('.project-card-icon')?.remove();
        image = document.createElement('img');
        image.className = 'project-thumbnail';
        image.alt = `${item.name} thumbnail`;
        media.prepend(image);
      }
      image.src = url;
    }
  }, [projects, sourceThumbnailUrls, homeProjectView, selectedGroupId]);
  useEffect(() => {
    selectedProjectId.current = project?.id ?? null;
    loadedProjectId.current = null;
    setAssets([]);
    setSourceFolder('');
    setSourceDirectory(null);
    setGeneratedScenes(null);
    setTimingMode('narration');
    setMusicFile('');
    setMusicStart(0);
    setMusicVolume(0.24);
    setAudioFadeOut(true);
    savedMusicSettings.current = { start: 0, volume: 0.24, fadeOut: true };
    setMusicModalOpen(false);
    setImportedJsonFile('');
    setProScriptInput('');
    setOutroImage('');
    setOutroAudioFile('');
    setOutroVideoFile('');
    setOutroGapDuration(1);
    setOutroDuration(null);
    setSubtitleStyle({ ...DEFAULT_SUBTITLE_STYLE });
    savedSubtitleStyle.current = { ...DEFAULT_SUBTITLE_STYLE };
    setSubtitleStyleOpen(false);
    if (!project) { setScenes([]); setAssets([]); return; }
    let cancelled = false;
    void loadSourceFolderHandle(project.id).then(handle => {
      if (!cancelled && handle) {
        setSourceDirectory(handle);
        setSourceFolder(handle.name);
        void loadProScript(handle, true);
        void readSourceThumbnail(handle).then(url => {
          if (!cancelled && url) setSourceThumbnailUrls(current => ({ ...current, [project.id]: url }));
        });
      }
    }).catch(() => undefined);
    Promise.all([fetch(`/api/projects/${project.id}/scenes`).then(r => r.json()), fetch(`/api/images?projectId=${project.id}`, { cache: 'no-store' }).then(r => r.json()), fetch(`/api/projects/${project.id}/audio?info=1`).then(r => r.json()), fetch(`/api/projects/${project.id}/music?info=1`).then(r => r.json()), fetch(`/api/projects/${project.id}/srt?info=1`).then(r => r.json()), fetch(`/api/projects/${project.id}/mappings`).then(r => r.json()), fetch(`/api/projects/${project.id}/outro`).then(r => r.json()), fetch(`/api/projects/${project.id}/subtitle-style`).then(r => r.json())]).then(([saved, files, audio, music, srt, mappings, outro, subtitleStyleResult]) => {
      if (cancelled) return;
      setScenes(saved.scenes.length ? saved.scenes : [{ id: newId(), image: '', startPhrase: '', includeCaption: true, zoom: false }]);
      setScript(saved.script ?? '');
      setTransition(saved.transition ?? 'cut');
      setTimingMode(saved.timingMode === 'music' || saved.timingMode === 'narration-music' ? saved.timingMode : 'narration');
      setNarrationFile(audio.filename ?? '');
      setMusicFile(music.filename ?? '');
      savedMusicSettings.current = { start: Number(music.start ?? 0), volume: Number(music.volume ?? 0.24), fadeOut: music.fadeOut !== false };
      setMusicStart(savedMusicSettings.current.start);
      setMusicVolume(savedMusicSettings.current.volume);
      setAudioFadeOut(savedMusicSettings.current.fadeOut);
      setOutroImage(outro.imageFilename ?? '');
      setOutroAudioFile(outro.audioFilename ?? '');
      setOutroVideoFile(outro.videoFilename ?? '');
      setOutroGapDuration(Number(outro.gapDuration ?? 1));
      setOutroDuration(outro.duration === null || outro.duration === undefined ? null : Number(outro.duration));
      setSrtFile(srt.filename ?? '');
      setSavedJsonFile(mappings.filename ?? '');
      setAssets((files as string[]).map(filename => ({ id: filename, filename, previewUrl: `/api/images?projectId=${encodeURIComponent(project.id)}&filename=${encodeURIComponent(filename)}`, mediaType: /\.(mp4|webm|mov)$/i.test(filename) ? 'video' : 'image' })));
      if (isSubtitleStyle(subtitleStyleResult)) {
        savedSubtitleStyle.current = subtitleStyleResult;
        setSubtitleStyle(subtitleStyleResult);
      }
      loadedProjectId.current = project.id;
    });
    return () => { cancelled = true; };
  }, [project]);
  useEffect(() => {
    if (!project || loadedProjectId.current !== project.id) return;
    const timer = setTimeout(() => { void fetch(`/api/projects/${project.id}/scenes`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenes, script, transition, timingMode }) }); }, 500);
    return () => clearTimeout(timer);
  }, [project, scenes, script, transition, timingMode]);
  useEffect(() => {
    if (!project || loadedProjectId.current !== project.id) return;
    const timer = setTimeout(() => { void fetch(`/api/projects/${project.id}/outro`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageFilename: outroImage || null, videoFilename: outroVideoFile || null, gapDuration: outroGapDuration, duration: outroDuration }) }); }, 450);
    return () => clearTimeout(timer);
  }, [project, outroImage, outroVideoFile, outroGapDuration, outroDuration]);
  useEffect(() => {
    document.querySelectorAll<HTMLImageElement>('.timeline-scene img[alt]').forEach(image => {
      if (!/\.(mp4|webm|mov)$/i.test(image.alt) || image.dataset.videoReady === '1') return;
      const video = document.createElement('video');
      video.src = image.src;
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.autoplay = true;
      video.loop = true;
      video.className = image.className;
      image.replaceWith(video);
    });
  }, [generatedScenes, assets]);

  async function saveSubtitleStyleSettings() {
    if (!project || subtitleStyleSaving) return;
    const projectId = project.id;
    setSubtitleStyleSaving(true);
    try {
      const response = await fetch(`/api/projects/${projectId}/subtitle-style`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(subtitleStyle) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not save subtitle settings.');
      if (selectedProjectId.current === projectId) {
        savedSubtitleStyle.current = { ...subtitleStyle };
        setSubtitleStyleOpen(false);
        messageApi.success('Subtitle settings saved to this project.');
      }
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : 'Could not save subtitle settings.');
    } finally {
      setSubtitleStyleSaving(false);
    }
  }

  function cancelSubtitleStyleSettings() {
    setSubtitleStyle({ ...savedSubtitleStyle.current });
    setSubtitleStyleOpen(false);
  }

  async function createNewProject() {
    try { const response = await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: projectName }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error); setProjects(current => [result, ...current]); if (selectedGroupId !== null) await moveProject(result, selectedGroupId === 'ungrouped' ? null : selectedGroupId); setProject(result); setProjectName(''); setCreateOpen(false); }
    catch (error) { messageApi.error(error instanceof Error ? error.message : 'Could not create project.'); }
  }

  async function createPhotoReel() {
    if (photoReelCreating || !photoReelFiles.length || !photoReelName.trim()) return;
    setPhotoReelCreating(true);
    try {
      const createdProjects: Project[] = [];
      let lastAsset: ImageAsset | null = null;
      let lastScene: EditorScene | null = null;
      for (const file of photoReelFiles) {
        const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Photo';
        const projectResponse = await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: `${photoReelName.trim()} - ${baseName}` }) });
        const createdProject = await projectResponse.json();
        if (!projectResponse.ok) throw new Error(createdProject.error ?? 'Could not create a reel project.');

        const imageData = new FormData();
        imageData.append('projectId', createdProject.id);
        imageData.append('file', file);
        const imageResponse = await fetch('/api/images', { method: 'POST', body: imageData });
        const uploadedImage = await imageResponse.json();
        if (!imageResponse.ok) throw new Error(uploadedImage.error ?? `Could not upload ${file.name}.`);

        const firstScene = { id: newId(), image: uploadedImage.filename, startPhrase: photoReelCaption.trim(), includeCaption: Boolean(photoReelCaption.trim()), zoom: true, duration: photoReelDuration };
        const scenesResponse = await fetch(`/api/projects/${createdProject.id}/scenes`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenes: [firstScene], script: photoReelCaption.trim(), transition: 'cut', timingMode: 'music' }) });
        if (!scenesResponse.ok) throw new Error(`Could not prepare the scene for ${file.name}.`);

        if (photoReelMusicFile) {
          const musicData = new FormData();
          musicData.append('file', photoReelMusicFile);
          const musicResponse = await fetch(`/api/projects/${createdProject.id}/music`, { method: 'POST', body: musicData });
          if (!musicResponse.ok) throw new Error(`Could not add music to ${file.name}.`);
        }
        createdProjects.push(createdProject);
        lastAsset = { id: uploadedImage.filename, filename: uploadedImage.filename, previewUrl: uploadedImage.previewUrl } as ImageAsset;
        lastScene = firstScene;
      }

      setProjects(current => [...createdProjects, ...current]);
      setProject(createdProjects[createdProjects.length - 1]);
      setAssets(lastAsset ? [lastAsset] : []);
      setScenes(lastScene ? [lastScene] : []);
      setScript(photoReelCaption.trim());
      setTimingMode('music');
      setSelectedGroupId(null);
      setPhotoReelOpen(false);
      setPhotoReelName('Photo reel');
      setPhotoReelCaption('');
      setPhotoReelFiles([]);
      setPhotoReelMusicFile(null);
      setView('composer-pro');
      messageApi.success(`${createdProjects.length} photo reel${createdProjects.length === 1 ? '' : 's'} ready. The last reel is open.`);
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : 'Could not create the photo reels.');
    } finally {
      setPhotoReelCreating(false);
    }
  }

  function suggestedCloneName(source: Project) {
    const base = `${source.name.slice(0, 70).trimEnd()} Copy`;
    let candidate = base;
    for (let index = 2; projects.some(item => item.name.toLocaleLowerCase() === candidate.toLocaleLowerCase()); index++) {
      candidate = `${base.slice(0, 76 - String(index).length)} ${index}`;
    }
    return candidate;
  }

  function openCloneModal(source?: Project) {
    const selected = source ?? visibleProjects[0] ?? projects[0];
    if (!selected) return;
    setCloneSourceId(selected.id);
    setCloneName(suggestedCloneName(selected));
    setCloneOpen(true);
  }

  async function cloneSelectedProject() {
    if (cloning || !cloneSourceId || !cloneName.trim()) return;
    if (projects.some(item => item.name.toLocaleLowerCase() === cloneName.trim().toLocaleLowerCase())) {
      messageApi.error('Choose a different name for the clone.');
      return;
    }
    setCloning(true);
    try {
      const response = await fetch(`/api/projects/${cloneSourceId}/clone`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: cloneName.trim() }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not clone project.');
      setProjects(current => [result, ...current]);
      setSelectedGroupId(result.groupId ?? 'ungrouped');
      setCloneOpen(false);
      messageApi.success(`Cloned project as ${result.name}.`);
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : 'Could not clone project.');
    } finally {
      setCloning(false);
    }
  }

  async function createGroup() {
    try {
      const response = await fetch('/api/groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newGroupName }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not create group.');
      setGroups(current => [...current, result].sort((a, b) => a.name.localeCompare(b.name)));
      setNewGroupName('');
      setCategoryCreateOpen(false);
      messageApi.success(`Created group “${result.name}”.`);
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Could not create group.'); }
  }

  async function renameGroup(group: ProjectGroup) {
    try {
      const name = groupDrafts[group.id] ?? group.name;
      const response = await fetch('/api/groups', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: group.id, name }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not rename group.');
      setGroups(current => current.map(item => item.id === group.id ? { ...item, name: name.trim() } : item).sort((a, b) => a.name.localeCompare(b.name)));
      setGroupDrafts(current => ({ ...current, [group.id]: name.trim() }));
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Could not rename group.'); }
  }

  async function deleteGroup(group: ProjectGroup) {
    const response = await fetch(`/api/groups?id=${encodeURIComponent(group.id)}`, { method: 'DELETE' });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Could not delete group.'); return; }
    setGroups(current => current.filter(item => item.id !== group.id));
    setProjects(current => current.map(item => item.groupId === group.id ? { ...item, groupId: null } : item));
    if (selectedGroupId === group.id) setSelectedGroupId(null);
    messageApi.success(`Deleted “${group.name}”. Its projects are now ungrouped.`);
  }

  async function moveProject(item: Project, groupId: string | null) {
    const response = await fetch(`/api/projects/${item.id}/group`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ groupId }) });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Could not move project.'); return; }
    setProjects(current => current.map(projectItem => projectItem.id === item.id ? { ...projectItem, groupId } : projectItem));
  }

  function handleManagerDrop(event: ReactDragEvent<HTMLElement>, groupId: string | null) {
    event.preventDefault();
    const projectId = event.dataTransfer.getData('text/plain');
    const item = projects.find(candidate => candidate.id === projectId);
    if (item) void moveProject(item, groupId);
    setManagerDragProjectId(null);
  }

  async function uploadThumbnail(item: Project, file?: File) {
    if (!file) return;
    const form = new FormData(); form.append('file', file);
    const response = await fetch(`/api/projects/${item.id}/thumbnail`, { method: 'POST', body: form });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Could not save thumbnail.'); return; }
    setProjects(current => current.map(projectItem => projectItem.id === item.id ? { ...projectItem, thumbnailFilename: result.filename } : projectItem));
  }

  async function uploadCategoryThumbnail(group: ProjectGroup, file?: File) {
    if (!file) return;
    const form = new FormData(); form.append('file', file);
    const response = await fetch(`/api/groups/${group.id}/thumbnail`, { method: 'POST', body: form });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Could not save category thumbnail.'); return; }
    setGroups(current => current.map(item => item.id === group.id ? { ...item, thumbnailFilename: result.filename } : item));
  }

  async function openProjectFolder(item: Project) {
    const response = await fetch(`/api/projects/${item.id}/open-folder`, { method: 'POST' });
    if (!response.ok) messageApi.error('Could not open project folder.');
  }

  async function deleteProject(item: Project) {
    const response = await fetch(`/api/projects/${item.id}`, { method: 'DELETE' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) { messageApi.error(result.error ?? 'Could not delete this project.'); return; }
    setProjects(current => current.filter(candidate => candidate.id !== item.id));
    if (project?.id === item.id) { setProject(null); setView('home'); }
    messageApi.success(`Deleted ${item.name} and its default project folder.`);
  }

  async function openNarrationModal() {
    setNarrationText(current => current || script.trim() || scenes.map(scene => scene.startPhrase.trim()).filter(Boolean).join(' '));
    setNarrationModalOpen(true);
    try {
      const response = await fetch(`/api/projects/${project?.id}/elevenlabs`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not load ElevenLabs voices.');
      setElevenVoices(result.voices ?? []);
      setElevenVoiceId(current => current || result.voices?.[0]?.id || '');
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Could not load ElevenLabs voices.'); }
  }

  async function generateNarration() {
    if (!project) return;
    try {
      setGeneratingNarration(true);
      const response = await fetch(`/api/projects/${project.id}/elevenlabs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: narrationText, voiceId: elevenVoiceId, modelId: 'eleven_multilingual_v2', filename: 'narration.mp3' }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not generate narration.');
      setNarrationFile(result.filename);
      setNarrationModalOpen(false);
      messageApi.success('ElevenLabs narration saved to this project.');
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Could not generate narration.'); }
    finally { setGeneratingNarration(false); }
  }

  function update(id: string, change: Partial<EditorScene>) { setScenes((current) => current.map((scene) => scene.id === id ? { ...scene, ...change } : scene)); }
  async function generateScenes() {
    let mappedScenes = scenes.filter(scene => scene.image || scene.startPhrase);
    let nextScenes: EditorScene[];
    let source: 'numbered script' | 'current mappings' | 'imported images';

    if (timingMode !== 'music' && proScriptInput.trim()) {
      try {
        const parsed = parseNumberedScript(proScriptInput);
        nextScenes = parsed.map(scene => ({ ...scene, id: newId(), includeCaption: true, zoom: false }));
        mappedScenes = nextScenes;
        source = 'numbered script';
      } catch (error) {
        messageApi.error(error instanceof Error ? error.message : 'Could not parse the numbered script.');
        return;
      }
    } else if (mappedScenes.length) {
      nextScenes = mappedScenes;
      source = 'current mappings';
    } else {
      nextScenes = assets.map(asset => ({ id: newId(), image: asset.filename, startPhrase: '', includeCaption: true, zoom: false }));
      source = 'imported images';
    }
    if (!nextScenes.length) { messageApi.warning('Import images or a scenes.json mapping before generating scenes.'); return; }
    if (timingMode !== 'music' && srtFile) {
      const response = await fetch(`/api/projects/${project?.id}/srt`);
      if (response.ok) {
        const phrases = srtPhrases(await response.text());
        nextScenes = nextScenes.map((scene, index) => ({ ...scene, startPhrase: scene.startPhrase || phrases[index] || '' }));
      }
    }
    setScenes(nextScenes);
    setGeneratedScenes(nextScenes);
    messageApi.success(`Populated ${nextScenes.length} scene${nextScenes.length === 1 ? '' : 's'} from ${source}.`);
  }
  function addAssets(added: ImageAsset[], forProjectId: string) {
    if (selectedProjectId.current !== forProjectId) return;
    setAssets((current) => [...new Map([...current, ...added].map((asset) => [asset.filename, asset])).values()].sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' })));
  }
  async function deleteAsset(asset: ImageAsset) {
    if (!project) return;
    const projectId = project.id;
    const query = new URLSearchParams({ projectId, filename: asset.filename });
    const response = await fetch(`/api/images?${query}`, { method: 'DELETE' });
    if (!response.ok) { const result = await response.json(); messageApi.error(result.error ?? 'Image could not be deleted.'); return; }
    if (selectedProjectId.current !== projectId) return;
    setAssets(current => current.filter(item => item.filename !== asset.filename));
    setScenes(current => current.map(scene => scene.image === asset.filename ? { ...scene, image: '' } : scene));
    messageApi.success('Image deleted.');
  }

  function onDragEnd(event: DragEndEvent) {
    setDragAsset(null);
    const { active, over } = event;
    if (!over) return;
    if (active.data.current?.type === 'media' && (over.data.current?.type === 'media-target' || over.data.current?.type === 'scene')) {
      const id = String(over.data.current.sceneId); const filename = String(active.data.current.filename);
      update(id, { image: filename }); return;
    }
    if (active.data.current?.type === 'scene' && (over.data.current?.type === 'scene' || over.data.current?.type === 'media-target')) {
      const targetId = String(over.data.current.sceneId);
      setScenes((current) => { const from = current.findIndex((scene) => scene.id === active.id); const to = current.findIndex((scene) => scene.id === targetId); return from < 0 || to < 0 ? current : arrayMove(current, from, to); });
    }
  }

  function onDragStart(event: DragStartEvent) {
    if (event.active.data.current?.type === 'media') {
      const filename = String(event.active.data.current.filename);
      setDragAsset(assets.find(asset => asset.filename === filename) ?? null);
    }
  }

  async function importJson(file?: File) {
    if (!file) return;
    try {
      const imported = parseMappings(JSON.parse(await file.text()));
      setScenes(imported.map((scene) => ({ ...scene, id: newId() })));
      setImportedJsonFile(file.name);
      messageApi.success(`Imported ${imported.length} scene${imported.length === 1 ? '' : 's'}.`);
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Could not read this JSON file.'); }
  }

  function exportFile() {
    if (issues.some((issue) => issue.kind === 'missing' || ((view !== 'composer-pro' || timingMode === 'narration' || timingMode === 'narration-music') && issue.kind === 'empty'))) { messageApi.error(view === 'composer-pro' && timingMode === 'music' ? 'Add an image to every scene before exporting.' : 'Add an image and narration phrase to every scene before exporting.'); return; }
    if (view !== 'composer-pro' && missingOnImport.length) { messageApi.error('Reconnect all missing images or videos before exporting.'); return; }
    const blob = new Blob([json], { type: 'application/json' }); const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'scenes.json'; anchor.click(); URL.revokeObjectURL(url);
  }

  function parseProScript() {
    try {
      const parsed = parseNumberedScript(proScriptInput);
      const parsedScenes = parsed.map(scene => ({ ...scene, id: newId(), includeCaption: true, zoom: false }));
      setScenes(parsedScenes);
      setGeneratedScenes(parsedScenes);
      messageApi.success(`Parsed ${parsedScenes.length} scene${parsedScenes.length === 1 ? '' : 's'}. You can now export JSON.`);
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Could not parse the numbered script.'); }
  }

  async function saveProScript() {
    if (!project) return;
    const directory = sourceDirectory ?? await loadSourceFolderHandle(project.id).catch(() => null);
    if (!directory?.getFileHandle) { messageApi.error('Choose the source folder before saving the numbered script.'); return; }
    try {
      const permission = await directory.queryPermission?.({ mode: 'readwrite' });
      if (permission !== 'granted' && await directory.requestPermission?.({ mode: 'readwrite' }) !== 'granted') {
        messageApi.error('Folder access was not granted. Choose the source folder again, then retry.');
        return;
      }
      const file = await directory.getFileHandle('numbered-script.txt', { create: true });
      const writable = await file.createWritable();
      await writable.write(new Blob([proScriptInput], { type: 'text/plain;charset=utf-8' }));
      await writable.close();
      messageApi.success(`Saved numbered-script.txt in ${directory.name}.`);
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Could not save the numbered script in the source folder.'); }
  }

  async function loadProScript(directoryOverride?: FolderEntry, silent = false) {
    if (!project) return;
    const directory = directoryOverride ?? sourceDirectory ?? await loadSourceFolderHandle(project.id).catch(() => null);
    if (!directory?.getFileHandle) { messageApi.error('Choose the source folder before loading the numbered script.'); return; }
    try {
      const permission = await directory.queryPermission?.({ mode: 'readwrite' });
      if (permission !== 'granted' && await directory.requestPermission?.({ mode: 'readwrite' }) !== 'granted') {
        messageApi.error('Folder access was not granted. Choose the source folder again, then retry.');
        return;
      }
      const file = await directory.getFileHandle('numbered-script.txt', { create: false });
      if (!file.getFile) throw new Error('Could not read numbered-script.txt from the source folder.');
      setProScriptInput(await (await file.getFile()).text());
      if (!silent) messageApi.success(`Loaded numbered-script.txt from ${directory.name}.`);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError' && silent) return;
      if (!silent) messageApi.error(error instanceof DOMException && error.name === 'NotFoundError' ? 'No numbered-script.txt was found in the selected source folder.' : error instanceof Error ? error.message : 'Could not load the numbered script from the source folder.');
    }
  }

  async function copyJson() {
    try { await navigator.clipboard.writeText(json); messageApi.success('JSON copied to clipboard.'); }
    catch { messageApi.error('Clipboard access is unavailable in this browser.'); }
  }

  async function saveJsonToProject() {
    if (!project) return;
    const response = await fetch(`/api/projects/${project.id}/mappings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenes }) });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Could not save JSON to the project.'); return; }
    messageApi.success('Saved scenes.json to this project. Video Composer uses the same project scenes.');
    setSavedJsonFile(result.filename);
    setImportedJsonFile('');
  }

  async function deleteSavedJson() {
    if (!project) return;
    const response = await fetch(`/api/projects/${project.id}/mappings`, { method: 'DELETE' });
    if (!response.ok) { messageApi.error('Could not delete saved JSON.'); return; }
    setSavedJsonFile(''); messageApi.success('Saved JSON deleted.');
  }

  async function renderPreviewVideo() {
    if (!project || !scenes.some(scene => scene.image)) return;
    try {
      setRenderingPreview(true);
      setPreviewProgress(0);
      const response = await fetch(`/api/projects/${project.id}/export-video`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ images: assets.map(asset => asset.filename), scenes, transition, timingMode: view === 'composer-pro' ? timingMode : 'narration', musicSettings: savedMusicSettings.current, captions: burnCaptions, subtitleStyle }) });
      const started = await response.json();
      if (!response.ok) throw new Error(started.error ?? 'Could not render preview video.');
      let status: { status: string; progress: number; error?: string } = { status: 'running', progress: 0 };
      while (status.status === 'running') {
        await new Promise(resolve => setTimeout(resolve, 500));
        const result = await fetch(`/api/projects/${project.id}/export-video?jobId=${encodeURIComponent(started.jobId)}`);
        status = await result.json();
        if (!result.ok) throw new Error(status.error ?? 'Preview video rendering failed.');
        setPreviewProgress(status.status === 'done' ? 100 : Math.min(99, status.progress ?? 0));
      }
      if (status.status !== 'done') throw new Error(status.error ?? 'Preview video rendering failed.');
      const fileResponse = await fetch(`/api/projects/${project.id}/export-video?jobId=${encodeURIComponent(started.jobId)}&download=1`);
      if (!fileResponse.ok) throw new Error('Could not load the rendered preview video.');
      const blob = await fileResponse.blob();
      setPreviewVideoUrl(current => { if (current) URL.revokeObjectURL(current); return URL.createObjectURL(blob); });
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : 'Could not render preview video.');
    } finally {
      setRenderingPreview(false);
    }
  }

  async function exportVideo() {
    if (!project || !assets.length) {
      messageApi.error('Import at least one image or video before exporting video.');
      return;
    }
    let outputDirectory = view === 'composer-pro' ? sourceDirectory : null;
    if (outputDirectory) {
      try {
        let permission = await outputDirectory.queryPermission?.({ mode: 'readwrite' });
        if (permission !== 'granted') permission = await outputDirectory.requestPermission?.({ mode: 'readwrite' });
        if (permission !== 'granted') outputDirectory = null;
      } catch {
        outputDirectory = null;
      }
      if (!outputDirectory && sourceDirectory) {
        messageApi.warning('Folder write access was not granted. The video will download through your browser instead.');
      }
    }
    let exportSucceeded = false;
    try {
      cancelRequested.current = false;
      exportJobId.current = null;
      setExporting(true); setExportCompleted(false); setExportProgress(0);
      const response = await fetch(`/api/projects/${project.id}/export-video`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ images: assets.map(asset => asset.filename), scenes, transition, timingMode: view === 'composer-pro' ? timingMode : 'narration', musicSettings: savedMusicSettings.current, captions: burnCaptions, subtitleStyle }) });
      const started = await response.json();
      if (!response.ok) throw new Error(started.error ?? 'Video export failed.');
      exportJobId.current = started.jobId;
      let status: { status: string; progress: number; error?: string } = { status: 'running', progress: 0 };
      let displayedProgress = 0;
      while (status.status === 'running') {
        await new Promise(resolve => setTimeout(resolve, 500));
        const result = await fetch(`/api/projects/${project.id}/export-video?jobId=${encodeURIComponent(started.jobId)}`);
        if (cancelRequested.current) return;
        status = await result.json();
        if (status.status === 'running') {
          displayedProgress = Math.min(99, Math.max(displayedProgress + 1, status.progress ?? 0));
          setExportProgress(displayedProgress);
        } else {
          setExportProgress(status.status === 'done' ? 100 : displayedProgress);
        }
        if (!result.ok) throw new Error(status.error ?? 'Video export failed.');
      }
      const fileResponse = await fetch(`/api/projects/${project.id}/export-video?jobId=${encodeURIComponent(started.jobId)}&download=1`);
      if (!fileResponse.ok) throw new Error('Could not download the exported video.');
      const blob = await fileResponse.blob();
      setExportVideoUrl(current => { if (current) URL.revokeObjectURL(current); return URL.createObjectURL(blob); });
      const filename = `${project.name.replace(/[^a-z0-9-_]+/gi, '-')}.mp4`;
      if (outputDirectory?.getFileHandle) {
        try {
          const fileHandle = await outputDirectory.getFileHandle(filename, { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(blob);
          await writable.close();
          playExportCompleteDing();
          messageApi.success(`Video saved to the ${sourceFolder} source folder.`);
          exportSucceeded = true;
          return;
        } catch {
          messageApi.warning('Could not write to the source folder. The video will download through your browser instead.');
        }
      }
      const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
      playExportCompleteDing();
      messageApi.success('Video exported as MP4.');
      exportSucceeded = true;
    } catch (error) { if (!cancelRequested.current) messageApi.error(error instanceof Error ? error.message : 'Video export failed.'); }
    finally {
      exportJobId.current = null;
      if (exportSucceeded) {
        setExportProgress(100);
        setExportCompleted(true);
        setExporting(true);
      } else {
        setExportCompleted(false);
        setExporting(false);
      }
    }
  }

  async function cancelExport() {
    const jobId = exportJobId.current;
    cancelRequested.current = true;
    if (jobId && project) await fetch(`/api/projects/${project.id}/export-video?jobId=${encodeURIComponent(jobId)}`, { method: 'DELETE' }).catch(() => undefined);
    exportJobId.current = null;
    setExporting(false);
    setExportCompleted(false);
    setExportProgress(0);
    messageApi.info('Video export cancelled.');
  }

  function closeCompletedExport() {
    setExporting(false);
    setExportCompleted(false);
    if (exportVideoUrl) {
      URL.revokeObjectURL(exportVideoUrl);
      setExportVideoUrl('');
    }
  }

  async function importNarration(file?: File) {
    if (!project || !file) return;
    const body = new FormData(); body.append('file', file);
    const response = await fetch(`/api/projects/${project.id}/audio`, { method: 'POST', body });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Narration upload failed.'); return; }
    if (selectedProjectId.current === project.id) setNarrationFile(result.filename);
    messageApi.success('Narration MP3 saved to this project.');
  }

  async function importMusic(file?: File) {
    if (!project || !file) return;
    const body = new FormData(); body.append('file', file);
    const response = await fetch(`/api/projects/${project.id}/music`, { method: 'POST', body });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Music upload failed.'); return; }
    if (selectedProjectId.current === project.id) setMusicFile(result.filename);
    messageApi.success('Music MP3 saved to this project.');
  }

  async function saveMusicSettings() {
    if (!project) return;
    setMusicSettingsSaving(true);
    try {
      const response = await fetch(`/api/projects/${project.id}/music`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ start: musicStart, volume: musicVolume, fadeOut: audioFadeOut }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not save music settings.');
      setMusicStart(Number(result.start));
      setMusicVolume(Number(result.volume));
      setAudioFadeOut(result.fadeOut === true);
      savedMusicSettings.current = { start: Number(result.start), volume: Number(result.volume), fadeOut: result.fadeOut === true };
      setMusicModalOpen(false);
      messageApi.success('Audio settings saved.');
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : 'Could not save audio settings.');
    } finally {
      setMusicSettingsSaving(false);
    }
  }

  async function importOutroAudio(file?: File) {
    if (!project || !file) return;
    const body = new FormData(); body.append('file', file);
    const response = await fetch(`/api/projects/${project.id}/outro`, { method: 'POST', body });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Outro audio upload failed.'); return; }
    setOutroAudioFile(result.audioFilename);
    setOutroVideoFile('');
    messageApi.success('Outro audio saved separately from the narration.');
  }

  async function importOutroImage(file?: File) {
    if (!project || !file) return;
    const body = new FormData(); body.append('file', file); body.append('projectId', project.id);
    const response = await fetch('/api/images', { method: 'POST', body });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Outro image upload failed.'); return; }
    addAssets([{ id: result.filename, filename: result.filename, previewUrl: result.previewUrl }], project.id);
    setOutroImage(result.filename);
    messageApi.success('Outro image saved to this project.');
  }

  async function importOutroVideo(file?: File) {
    if (!project || !file) return;
    const body = new FormData(); body.append('file', file);
    const response = await fetch(`/api/projects/${project.id}/outro`, { method: 'POST', body });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Outro video upload failed.'); return; }
    setOutroVideoFile(result.videoFilename);
    setOutroImage(''); setOutroAudioFile('');
    messageApi.success('Outro video saved to this project.');
  }

  async function removeOutro() {
    if (!project) return;
    const response = await fetch(`/api/projects/${project.id}/outro`, { method: 'DELETE' });
    if (!response.ok) { messageApi.error('Could not clear the outro settings.'); return; }
    setOutroImage(''); setOutroAudioFile(''); setOutroVideoFile(''); setOutroGapDuration(1); setOutroDuration(null);
  }

  async function importSrt(file?: File) {
    if (!project || !file) return;
    const body = new FormData(); body.append('file', file);
    const response = await fetch(`/api/projects/${project.id}/srt`, { method: 'POST', body });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'SRT import failed.'); return; }
    setSrtFile(result.filename); messageApi.success('SRT saved to this project.');
  }

  function openTranscriptionModal() {
    setTranscriptionScript(view === 'composer-pro' ? proScriptInput : script);
    setTranscriptionModalOpen(true);
  }

  async function transcribeNarration(scriptOverride?: string) {
    if (!project || !narrationFile) { messageApi.error('Upload an MP3 narration first.'); return; }
    setTranscriptionModalOpen(false);
    setTranscribing(true);
    try {
      const response = await fetch(`/api/projects/${project.id}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ script: scriptOverride ?? (view === 'composer-pro' ? proScriptInput : script) }) });
      const result = await response.json();
      if (!response.ok) { messageApi.error(result.error ?? 'Local Whisper transcription failed.'); return; }
      setSrtFile(result.srtFilename ?? 'captions.srt');
      let sourceFolderSaved = false;
      if (sourceDirectory?.getFileHandle && typeof result.srt === 'string') {
        try {
          let permission = await sourceDirectory.queryPermission?.({ mode: 'readwrite' });
          if (permission !== 'granted') permission = await sourceDirectory.requestPermission?.({ mode: 'readwrite' });
          if (permission === 'granted') {
            const srtHandle = await sourceDirectory.getFileHandle('captions.srt', { create: true });
            const srtWriter = await srtHandle.createWritable();
            await srtWriter.write(new Blob([result.srt], { type: 'text/plain' }));
            await srtWriter.close();
            if (typeof result.timingJson === 'string') {
              const timingHandle = await sourceDirectory.getFileHandle('image-timing.json', { create: true });
              const timingWriter = await timingHandle.createWritable();
              await timingWriter.write(new Blob([result.timingJson], { type: 'application/json' }));
              await timingWriter.close();
            }
            sourceFolderSaved = true;
          }
        } catch { sourceFolderSaved = false; }
      }
      messageApi.success(`Transcription complete${result.usedScript ? ' using your script text' : ''}. Generated ${result.srtFilename} and ${result.timingFilename}${sourceFolderSaved ? ` in ${sourceFolder}` : ''}.`);
      if (sourceDirectory && !sourceFolderSaved) messageApi.warning('The files were saved to the project, but could not be written to the selected source folder.');
      if (result.unmatchedScenes?.length) messageApi.warning(`${result.unmatchedScenes.length} scene phrase(s) did not match the transcript.`);
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : 'Local Whisper transcription failed.');
    } finally { setTranscribing(false); }
  }

  async function importAssets(files: FileList | File[] | null) {
    if (!files) return;
    for (const file of Array.from(files)) {
      const extension = file.name.split('.').pop()?.toLowerCase();
      if (['png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm', 'mov'].includes(extension ?? '')) {
        if (!project) continue;
        const body = new FormData(); body.append('file', file); body.append('projectId', project.id);
        const response = await fetch('/api/images', { method: 'POST', body }); const result = await response.json();
        if (!response.ok) { messageApi.error(result.error ?? `Could not import ${file.name}.`); continue; }
        addAssets([{ id: result.filename, filename: result.filename, previewUrl: result.previewUrl, mediaType: /\.(mp4|webm|mov)$/i.test(result.filename) ? 'video' : 'image' }], project.id);
      } else if (extension === 'mp3') await (view === 'composer-pro' && timingMode === 'music' ? importMusic(file) : importNarration(file));
      else if (extension === 'srt') await importSrt(file);
      else if (extension === 'json') await importJson(file);
      else messageApi.warning(`Unsupported file: ${file.name}`);
    }
  }

  async function importFolder(files: FileList | File[] | null, selectedFolderName?: string): Promise<boolean> {
    if (!files?.length) return false;
    // The webkitdirectory fallback returns nested files too. Keep only files
    // whose relative path is root/filename; native picker Files have no path.
    const selected = Array.from(files).filter(file => {
      const relativePath = file.webkitRelativePath;
      return !relativePath || relativePath.split(/[\\/]/).filter(Boolean).length <= 2;
    });
    if (!selected.length) { messageApi.warning('No files were found directly in this folder.'); return false; }
    const folderName = selectedFolderName || selected[0].webkitRelativePath?.split('/')[0] || 'Selected folder';
    const supported = selected.filter(file => /\.(png|jpe?g|webp|mp4|webm|mov|mp3|srt|json)$/i.test(file.name));
    if (!supported.length) { messageApi.warning('No supported images, MP3, SRT, or scenes.json files were found in this folder.'); return false; }
    setSourceFolder(folderName);
    const images = supported.filter(file => /\.(png|jpe?g|webp|mp4|webm|mov)$/i.test(file.name));
    const audio = supported.filter(file => /\.mp3$/i.test(file.name)).sort((a, b) => Number(/^narration\.mp3$/i.test(b.name)) - Number(/^narration\.mp3$/i.test(a.name)) || a.name.localeCompare(b.name));
    const subtitles = supported.filter(file => /\.srt$/i.test(file.name)).sort((a, b) => Number(/^captions\.srt$/i.test(b.name)) - Number(/^captions\.srt$/i.test(a.name)) || a.name.localeCompare(b.name));
    const mappings = supported.filter(file => /^scenes\.json$/i.test(file.name));
    await importAssets([...images, ...audio.slice(0, 1), ...(timingMode === 'music' ? [] : subtitles.slice(0, 1)), ...mappings.slice(0, 1)]);
    return true;
  }

  async function chooseSourceFolder() {
    const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
    if (!picker) { setSourceDirectory(null); folderInput?.click(); return; }
    try {
      const directory = await picker.call(window, { mode: 'readwrite' });
      setSourceDirectory(directory);
      setSourceFolder(directory.name);
      void readSourceThumbnail(directory).then(url => {
        if (url && project) setSourceThumbnailUrls(current => ({ ...current, [project.id]: url }));
      });
      try { if (project) await saveSourceFolderHandle(project.id, directory); }
      catch { messageApi.warning('The source folder is available for this session but could not be saved for later refreshes.'); }
      const files: File[] = [];
      if (directory.values) {
        for await (const entry of directory.values()) {
          if (entry.kind === 'file' && entry.getFile) files.push(await entry.getFile());
        }
      }
      await importFolder(files, directory.name);
      await loadProScript(directory, true);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      messageApi.error(error instanceof Error ? error.message : 'Could not read the selected folder.');
    }
  }

  async function refreshSourceFolder() {
    setRefreshingSource(true);
    try {
      const directory = sourceDirectory ?? (project ? await loadSourceFolderHandle(project.id).catch(() => null) : null);
      if (directory) {
        setSourceDirectory(directory);
        let permission = await directory.queryPermission?.({ mode: 'readwrite' });
        if (permission !== 'granted' && directory.requestPermission) {
          permission = await directory.requestPermission({ mode: 'readwrite' });
        }
        if (permission && permission !== 'granted') {
          messageApi.error('Permission to read the source folder was not granted.');
          return;
        }
        const files: File[] = [];
        if (directory.values) {
          for await (const entry of directory.values()) {
            if (entry.kind === 'file' && entry.getFile) files.push(await entry.getFile());
          }
        }
        if (await importFolder(files, directory.name)) {
          await loadProScript(directory, true);
          const refreshToken = Date.now();
          setAssets(current => current.map(asset => ({ ...asset, previewUrl: `/api/images?projectId=${encodeURIComponent(project!.id)}&filename=${encodeURIComponent(asset.filename)}&refresh=${refreshToken}` })));
          messageApi.success('Source folder reread.');
        }
        return;
      }
      if (!directory) {
        if (!project) return;
        const [imagesResponse, audioResponse, musicResponse, srtResponse, mappingsResponse, outroResponse] = await Promise.all([
          fetch(`/api/images?projectId=${project.id}`),
          fetch(`/api/projects/${project.id}/audio?info=1`),
          fetch(`/api/projects/${project.id}/music?info=1`),
          fetch(`/api/projects/${project.id}/srt?info=1`),
          fetch(`/api/projects/${project.id}/mappings`),
          fetch(`/api/projects/${project.id}/outro`),
        ]);
        if (![imagesResponse, audioResponse, musicResponse, srtResponse, mappingsResponse, outroResponse].every(response => response.ok)) {
          throw new Error('Could not reread the project media.');
        }
        const [files, audio, music, srt, mappings, outro] = await Promise.all([
          imagesResponse.json(), audioResponse.json(), musicResponse.json(), srtResponse.json(), mappingsResponse.json(), outroResponse.json(),
        ]);
        const refreshToken = Date.now();
        setAssets((files as string[]).map(filename => ({ id: filename, filename, previewUrl: `/api/images?projectId=${encodeURIComponent(project.id)}&filename=${encodeURIComponent(filename)}&refresh=${refreshToken}` })));
        setNarrationFile(audio.filename ?? '');
        setMusicFile(music.filename ?? '');
        setSrtFile(srt.filename ?? '');
        setSavedJsonFile(mappings.filename ?? '');
        setOutroImage(outro.imageFilename ?? '');
        setOutroAudioFile(outro.audioFilename ?? '');
        setOutroVideoFile(outro.videoFilename ?? '');
        setOutroGapDuration(Number(outro.gapDuration ?? 1));
        setOutroDuration(outro.duration === null || outro.duration === undefined ? null : Number(outro.duration));
        messageApi.success('Project folder reread.');
        return;
      }
    } catch (error) {
      messageApi.error(error instanceof Error ? error.message : 'Could not reread the source folder.');
    } finally {
      setRefreshingSource(false);
    }
  }

    return <main className={`app-shell ${view === 'composer-pro' && timingMode === 'music' ? 'music-project' : ''}`}>
    {contextHolder}
    <header className="topbar">
      <div className="brand"><button type="button" className="brand-mark" aria-label="Go to Home" title="Home" onClick={() => setView('home')}><HomeOutlined /></button>{view === 'home' && selectedGroupId !== null ? <Button className="navbar-back-button" icon={<LeftOutlined />} onClick={() => setSelectedGroupId(null)}>Categories</Button> : view !== 'home' ? <Button className="navbar-back-button" icon={<LeftOutlined />} onClick={() => setView('home')}>Back</Button> : null}</div>
      <div className="toolbar-actions">
        <Button className="theme-toggle-button" icon={darkMode ? <SunOutlined /> : <MoonOutlined />} onClick={() => setDarkMode(value => !value)} aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}>{darkMode ? 'Light' : 'Dark'}</Button>
        {(view === 'builder' || view === 'composer' || view === 'composer-pro') && projects.length > 0 && <div className="project-switcher"><label htmlFor="project-select" title="Project" aria-hidden="true"><FolderOpenOutlined /></label><select id="project-select" aria-label="Current project" value={project?.id ?? ''} onChange={(e) => setProject(projects.find(p => p.id === e.target.value) ?? null)}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
        {view === 'home' && <><Button className="home-nav-button" icon={<VideoCameraOutlined />} onClick={() => setPhotoReelOpen(true)}>Make reels</Button><Button className="home-nav-button" icon={<FolderOpenOutlined />} onClick={() => setView('project-manager')}>Projects</Button><Button className="home-nav-button" icon={<AppstoreOutlined />} onClick={() => setView('category-manager')}>Categories</Button></>}
        {view === 'home' && projects.length > 0 && <Button icon={<CopyOutlined />} onClick={() => openCloneModal()}>Clone Project</Button>}
        {view === 'builder' && <Button type="primary" icon={<DownloadOutlined />} onClick={exportFile}>Export JSON</Button>}
    {(view === 'composer' || view === 'composer-pro') && <>{view === 'composer' && <Checkbox checked={burnCaptions} onChange={event => setBurnCaptions(event.target.checked)}>Burn captions</Checkbox>}{view === 'composer-pro' && <><Button icon={<AudioOutlined />} onClick={() => void openNarrationModal()}>Build Narration</Button><Button onClick={() => setSubtitleStyleOpen(true)}>Subtitle Style</Button><Button onClick={() => setPreviewModalOpen(true)}>Open Preview</Button><Button type="primary" onClick={() => void generateScenes()}>Generate Scenes</Button></>}{view === 'composer' && <Button type="primary" icon={<DownloadOutlined />} loading={exporting} onClick={() => void exportVideo()}>Export Video</Button>}</>}
      </div>
    </header>
    <Modal title="Create a new project" open={createOpen} okText="Create project" onOk={() => void createNewProject()} onCancel={() => { setCreateOpen(false); setProjectName(''); }} okButtonProps={{ disabled: !projectName.trim() }}>
      <p>Creates Images, Audio, Script, and SRT folders for this project.</p>
      <Input autoFocus value={projectName} onChange={e => setProjectName(e.target.value)} onPressEnter={() => void createNewProject()} placeholder="Project name" maxLength={80} />
    </Modal>
    <Modal title="Make reels from photos" open={photoReelOpen} okText="Create photo reels" onOk={() => void createPhotoReel()} onCancel={() => { setPhotoReelOpen(false); setPhotoReelFiles([]); setPhotoReelMusicFile(null); }} confirmLoading={photoReelCreating} okButtonProps={{ disabled: !photoReelFiles.length || !photoReelName.trim() }}>
      <div className="photo-reel-modal">
        <p>Each photo becomes its own vertical reel. The duration and music below are applied to every reel.</p>
        <label className="photo-reel-upload"><span>{photoReelFiles.length ? `${photoReelFiles.length} photo${photoReelFiles.length === 1 ? '' : 's'} selected` : 'Choose photos'}</span><Button onClick={() => document.getElementById('photo-reel-files')?.click()}>{photoReelFiles.length ? 'Replace photos' : 'Browse'}</Button><input id="photo-reel-files" hidden multiple type="file" accept="image/png,image/jpeg,image/webp" onChange={event => setPhotoReelFiles(Array.from(event.target.files ?? []))} /></label>
        {photoReelFiles.length > 0 && <div className="photo-reel-file-list">{photoReelFiles.slice(0, 4).map(file => <span key={`${file.name}-${file.lastModified}`}>{file.name}</span>)}{photoReelFiles.length > 4 && <span>+{photoReelFiles.length - 4} more</span>}</div>}
        <div className="photo-reel-settings-grid"><label>Reel name prefix<Input value={photoReelName} onChange={event => setPhotoReelName(event.target.value)} maxLength={60} /></label><label>Duration per reel<InputNumber min={1} max={120} step={0.5} value={photoReelDuration} onChange={value => setPhotoReelDuration(Number(value ?? 5))} addonAfter="sec" /></label></div>
        <label className="photo-reel-upload"><span>{photoReelMusicFile ? photoReelMusicFile.name : 'No global music selected'}</span><Button onClick={() => document.getElementById('photo-reel-music')?.click()}>{photoReelMusicFile ? 'Replace music' : 'Choose MP3'}</Button><input id="photo-reel-music" hidden type="file" accept=".mp3,audio/mpeg" onChange={event => setPhotoReelMusicFile(event.target.files?.[0] ?? null)} /></label>
        <label>Caption (optional)<Input.TextArea value={photoReelCaption} onChange={event => setPhotoReelCaption(event.target.value)} autoSize={{ minRows: 3, maxRows: 6 }} placeholder="Add a short caption for the opening scene" maxLength={240} showCount /></label>
      </div>
    </Modal>
    <Modal title="Clone project" open={cloneOpen} okText="Clone project" onOk={() => void cloneSelectedProject()} onCancel={() => setCloneOpen(false)} confirmLoading={cloning} okButtonProps={{ disabled: !cloneSourceId || !cloneName.trim() || projects.some(item => item.name.toLocaleLowerCase() === cloneName.trim().toLocaleLowerCase()) }}>
      <p>Copies project images, audio, script, scenes, and settings into a new project. Generated exports and the external source-folder connection are not copied.</p>
      <label htmlFor="clone-source">Source project</label>
      <Select id="clone-source" value={cloneSourceId} onChange={value => { setCloneSourceId(value); const selected = projects.find(item => item.id === value); if (selected) setCloneName(suggestedCloneName(selected)); }} options={projects.map(item => ({ value: item.id, label: item.name }))} style={{ width: '100%', marginBottom: 12 }} />
      <label htmlFor="clone-name">New project name</label>
      <Input id="clone-name" value={cloneName} onChange={event => setCloneName(event.target.value)} onPressEnter={() => void cloneSelectedProject()} maxLength={80} disabled={cloning} />
    </Modal>
    <Modal title="Create a new category" open={categoryCreateOpen} okText="Create category" onOk={() => void createGroup()} onCancel={() => { setCategoryCreateOpen(false); setNewGroupName(''); }} okButtonProps={{ disabled: !newGroupName.trim() }}>
      <Input autoFocus value={newGroupName} onChange={event => setNewGroupName(event.target.value)} onPressEnter={() => void createGroup()} placeholder="Category name" maxLength={60} />
    </Modal>
      <Modal title={<div className="export-modal-title"><span>{exportCompleted ? 'Export complete' : 'Exporting video'}</span><span className="export-elapsed">{formatElapsedTime(exportElapsedSeconds)}</span></div>} open={exporting} width={520} onCancel={() => { if (exportCompleted) closeCompletedExport(); else void cancelExport(); }} footer={exportCompleted ? <Button type="primary" onClick={closeCompletedExport}>Close</Button> : <Button onClick={() => void cancelExport()}>Cancel export</Button>} closable={false} maskClosable={false}><p>{exportCompleted ? <span className="export-complete-status"><CheckCircleOutlined /> Completed</span> : 'FFmpeg is encoding your video.'}</p><Progress percent={exportProgress} status={exportCompleted ? 'success' : 'active'} />{exportCompleted && exportVideoUrl && <video className="export-complete-video" controls playsInline src={exportVideoUrl}>Your browser does not support video playback.</video>}</Modal>
    <Modal title="Transcribing narration" open={transcribing} footer={null} closable={false} maskClosable={false}><p>Whisper is transcribing the MP3 locally. This can take a little while on the first run while the model is prepared.</p><Progress percent={100} status="active" showInfo={false} /></Modal>
    <Modal title="Audio settings" open={musicModalOpen && view === 'composer-pro'} okText="Save settings" cancelText="Cancel" onCancel={() => { setMusicStart(savedMusicSettings.current.start); setMusicVolume(savedMusicSettings.current.volume); setAudioFadeOut(savedMusicSettings.current.fadeOut); setMusicModalOpen(false); }} onOk={() => void saveMusicSettings()} confirmLoading={musicSettingsSaving} centered width={520}>
      <div className="music-settings-modal">
        {(timingMode === 'music' || timingMode === 'narration-music') && <>
          <p>The music level in the exported video uses this percentage. Narration stays at its original level.</p>
          <label>Start music after<InputNumber min={0} max={3600} step={0.5} precision={2} value={musicStart} onChange={value => setMusicStart(Number(value ?? 0))} addonAfter="s" /></label>
          <label>Background music volume<div className="music-volume-control"><Slider min={0} max={100} step={1} value={Math.round(musicVolume * 100)} onChange={value => setMusicVolume(Number(value) / 100)} /><InputNumber min={0} max={100} step={1} precision={0} value={Math.round(musicVolume * 100)} onChange={value => { if (value !== null) setMusicVolume(value / 100); }} addonAfter="%" aria-label="Background music volume percentage" /></div></label>
        </>}
        <Checkbox checked={audioFadeOut} onChange={event => setAudioFadeOut(event.target.checked)}>Fade out audio during the last 2 seconds</Checkbox>
      </div>
    </Modal>
    <Modal title="Transcribe MP3" open={transcriptionModalOpen} okText="Start transcription" cancelText="Cancel" onCancel={() => setTranscriptionModalOpen(false)} onOk={() => void transcribeNarration(transcriptionScript)} okButtonProps={{ disabled: !narrationFile }} width={720}>
      <p>Paste the numbered scene script to use it as the exact caption text. Whisper will provide the timing. Leave it blank to use Whisper’s transcription text.</p>
      <Input.TextArea value={transcriptionScript} onChange={event => setTranscriptionScript(event.target.value)} placeholder={'1. piso_01.jpeg\nLunes pa lang pero ₱200 na lang ang laman ng wallet ni Trixie.\n\n2. piso_02.jpeg\nBiyernes pa ang susunod na sahod.'} autoSize={{ minRows: 10, maxRows: 22 }} showCount />
    </Modal>
    <Modal title="Video preview" open={previewModalOpen && view === 'composer-pro'} onCancel={() => setPreviewModalOpen(false)} footer={null} width={900} centered className="pro-preview-modal">
      <div className="rendered-preview"><div className="rendered-preview-actions"><Button type="primary" icon={<VideoCameraOutlined />} loading={renderingPreview} disabled={!scenes.some(scene => scene.image)} onClick={() => void renderPreviewVideo()}>{previewVideoUrl ? 'Render latest changes' : 'Render video preview'}</Button>{renderingPreview && <span>Rendering… {previewProgress}%</span>}</div>{previewVideoUrl ? <video className="rendered-preview-video" controls playsInline src={previewVideoUrl}>Your browser does not support video playback.</video> : <div className="rendered-preview-empty">Render a preview to watch the composed video with its scene timing, transitions, captions, and audio.</div>}</div>
    </Modal>

    <Modal title="Subtitle Style" open={subtitleStyleOpen && view === 'composer-pro'} onCancel={cancelSubtitleStyleSettings} onOk={() => void saveSubtitleStyleSettings()} okText="Save" confirmLoading={subtitleStyleSaving} centered width="min(1100px, calc(100vw - 32px))">
      <div className="subtitle-style-layout">
        <div className="subtitle-preview-phone" onPointerMove={event => { if (!subtitleDragging) return; const rect = event.currentTarget.getBoundingClientRect(); const positionY = Math.round(Math.min(100, Math.max(0, ((event.clientY - rect.top) / rect.height) * 100))); setSubtitleStyle(current => ({ ...current, positionY })); }} onPointerUp={() => setSubtitleDragging(false)} onPointerLeave={() => setSubtitleDragging(false)}>
          <div className="subtitle-preview-image"><div className="subtitle-preview-caption" onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); setSubtitleDragging(true); }} style={{ top: `${subtitleStyle.positionY}%`, fontFamily: subtitleStyle.font, fontSize: `${Math.max(10, subtitleStyle.size * 1.25)}px`, color: subtitleStyle.color, textShadow: `${subtitleStyle.outlineWidth}px ${subtitleStyle.outlineWidth}px 0 ${subtitleStyle.outlineColor}, ${subtitleStyle.shadow}px ${subtitleStyle.shadow}px ${subtitleStyle.shadow * 2}px #000` , fontWeight: subtitleStyle.bold ? 700 : 400 }}>{subtitleStyle.wordOnly ? (subtitleSampleText.trim().split(/\s+/)[0] || 'Your') : (subtitleSampleText || 'Your subtitle text')}</div></div><span>Drag the subtitle to reposition</span>
        </div>
        <div className="subtitle-style-form">
          <section className="subtitle-style-section subtitle-style-section-wide"><h3>Content &amp; position</h3><label>Sample text<Input.TextArea value={subtitleSampleText} onChange={event => setSubtitleSampleText(event.target.value)} autoSize={{ minRows: 2, maxRows: 4 }} placeholder="Type sample subtitle text" /></label><label>Position preset<Select value={subtitleStyle.position} onChange={(value: SubtitleStyle['position']) => setSubtitleStyle(current => ({ ...current, position: value, positionY: value === 'top' ? 12 : value === 'middle' ? 50 : value === 'custom' ? current.positionY : 88 }))} options={[{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }, { value: 'custom', label: 'Custom' }]} /></label><label className="subtitle-position-slider">Vertical position ({Math.round(100 - subtitleStyle.positionY)}% from bottom)<Slider min={0} max={100} value={Math.round(100 - subtitleStyle.positionY)} onChange={value => setSubtitleStyle(current => ({ ...current, position: 'custom', positionY: 100 - Number(value) }))} /></label></section>
          <section className="subtitle-style-section"><h3>Typography</h3><label>Font<Select value={subtitleStyle.font} onChange={value => setSubtitleStyle(current => ({ ...current, font: value }))} options={['Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Impact', 'Segoe UI', 'Segoe UI Semibold', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'].map(value => ({ value, label: value }))} /></label><label>Size<InputNumber min={8} max={96} value={subtitleStyle.size} onChange={value => setSubtitleStyle(current => ({ ...current, size: Number(value ?? 20) }))} /></label><label>Text color<input type="color" value={subtitleStyle.color} onChange={event => setSubtitleStyle(current => ({ ...current, color: event.target.value }))} /></label><label>Outline color<input type="color" value={subtitleStyle.outlineColor} onChange={event => setSubtitleStyle(current => ({ ...current, outlineColor: event.target.value }))} /></label><label>Outline width<InputNumber min={0} max={8} step={0.5} value={subtitleStyle.outlineWidth} onChange={value => setSubtitleStyle(current => ({ ...current, outlineWidth: Number(value ?? 0) }))} /></label><label>Shadow<InputNumber min={0} max={8} step={0.5} value={subtitleStyle.shadow} onChange={value => setSubtitleStyle(current => ({ ...current, shadow: Number(value ?? 0) }))} /></label><Checkbox checked={subtitleStyle.bold} onChange={event => setSubtitleStyle(current => ({ ...current, bold: event.target.checked }))}>Bold text</Checkbox></section>
          <section className="subtitle-style-section"><h3>Caption container</h3><Checkbox checked={subtitleStyle.wordHighlight === true} onChange={event => setSubtitleStyle(current => ({ ...current, wordHighlight: event.target.checked, wordOnly: event.target.checked ? false : current.wordOnly }))}>Highlight spoken words</Checkbox><Checkbox checked={subtitleStyle.wordOnly === true} onChange={event => setSubtitleStyle(current => ({ ...current, wordOnly: event.target.checked, wordHighlight: event.target.checked ? false : current.wordHighlight }))}>Show only the current word</Checkbox><Checkbox disabled={subtitleStyle.blackBackground} checked={subtitleStyle.glassBackground} onChange={event => setSubtitleStyle(current => ({ ...current, glassBackground: event.target.checked }))}>Glass caption background</Checkbox><label className={subtitleStyle.blackBackground ? 'subtitle-control-disabled' : ''}>Glass opacity ({Math.round(subtitleStyle.glassOpacity * 100)}%)<Slider disabled={subtitleStyle.blackBackground} min={0.1} max={0.95} step={0.01} value={subtitleStyle.glassOpacity} onChange={value => setSubtitleStyle(current => ({ ...current, glassOpacity: Number(value) }))} /></label><Checkbox disabled={subtitleStyle.blackBackground} checked={subtitleStyle.glassBorder} onChange={event => setSubtitleStyle(current => ({ ...current, glassBorder: event.target.checked }))}>Glass border</Checkbox><Checkbox checked={subtitleStyle.blackBackground} onChange={event => setSubtitleStyle(current => ({ ...current, blackBackground: event.target.checked }))}>Black container background</Checkbox></section>
        </div>
      </div>
    </Modal>
    <Modal title="Build Narration with ElevenLabs" open={narrationModalOpen && view === 'composer-pro'} onCancel={() => setNarrationModalOpen(false)} onOk={() => void generateNarration()} okText="Build Narration" confirmLoading={generatingNarration} okButtonProps={{ disabled: !narrationText.trim() || !elevenVoiceId }} centered width={680}>
      <div className="narration-generator-form">
        <label>Voice<Select showSearch optionFilterProp="label" value={elevenVoiceId || undefined} onChange={setElevenVoiceId} placeholder="Choose a voice" options={elevenVoices.map(voice => ({ value: voice.id, label: voice.name }))} /></label>
        <label>Narration text<Input.TextArea value={narrationText} onChange={event => setNarrationText(event.target.value)} autoSize={{ minRows: 9, maxRows: 18 }} showCount maxLength={10000} placeholder="Write or paste your narration script here." /></label>
        <span className="pro-outro-help">The generated MP3 is saved as Audio/narration.mp3 in the selected project folder.</span>
      </div>
    </Modal>
    {view === 'composer-pro' && project && <div className="timing-mode-control"><label htmlFor="timing-mode">Scene timing</label><Select id="timing-mode" aria-label="Scene timing mode" value={timingMode} onChange={setTimingMode} options={[{ value: 'narration', label: 'Narration (SRT)' }, { value: 'narration-music', label: 'Narration + music' }, { value: 'music', label: 'Music only (manual durations)' }]} style={{ minWidth: 220 }} />{(timingMode === 'music' || timingMode === 'narration-music') && <><Button size="small" onClick={() => document.getElementById('music-upload')?.click()}>{musicFile ? 'Replace music MP3' : 'Choose music MP3'}</Button><input id="music-upload" hidden type="file" accept=".mp3,audio/mpeg" onChange={event => { void importMusic(event.target.files?.[0]); event.target.value = ''; }} /><span>{musicFile || 'No music selected'}</span></>}<Button size="small" onClick={() => setMusicModalOpen(true)}>Audio settings</Button><span>{timingMode === 'music' ? 'Set scene durations manually; music loops through the main video and outro.' : timingMode === 'narration-music' ? 'Narration controls timing and captions; music loops underneath the narration and continues through the outro.' : 'Scenes follow narration subtitles as before.'}</span></div>}
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      {loading ? <div className="project-empty">Loading projects…</div> : view === 'home' ? <section className="dashboard">{selectedGroupId === null ? <><div className="dashboard-intro"><div><h1>Categories</h1><p>Choose a category to see its projects.</p></div></div><div className="home-view-switch category-view-switch" role="group" aria-label="Category view"><span>View</span><Button size="small" type={categoryView === "cards" ? "primary" : "default"} aria-pressed={categoryView === "cards"} onClick={() => setCategoryView("cards")}>Cards</Button><Button size="small" type={categoryView === "list" ? "primary" : "default"} aria-pressed={categoryView === "list"} onClick={() => setCategoryView("list")}>List</Button><label className="home-sort-control">Sort<Select size="small" aria-label="Sort categories" value={categorySort} onChange={value => setCategorySort(value)} options={[{ value: "modified", label: "Recently Modified" }, { value: "alphabetical", label: "Alphabetical" }]} /></label></div><div className={`category-grid category-grid-${categoryView}`} aria-label="Project categories">{sortedCategoryGroups.map(group => { const count = projects.filter(item => item.groupId === group.id).length; return <button className="category-card" key={group.id} onClick={() => setSelectedGroupId(group.id)}><span className="category-card-icon">{group.thumbnailFilename ? <img src={`/api/groups/${group.id}/thumbnail`} alt="" /> : <FolderOpenOutlined />}</span><strong>{group.name}</strong><span>{count} project{count === 1 ? '' : 's'}</span></button>; })}{!groups.some(group => group.name.trim().toLowerCase() === 'uncategorized') && <button className="category-card" onClick={() => setSelectedGroupId('ungrouped')}><span className="category-card-icon"><FolderOpenOutlined /></span><strong>Uncategorized</strong><span>{projects.filter(item => !item.groupId).length} project{projects.filter(item => !item.groupId).length === 1 ? '' : 's'}</span></button>}</div></> : <><div className="dashboard-intro category-projects-heading"><div><div className="category-title-row"><div className="category-title-group"><span className="category-title-icon">{selectedGroupId === 'ungrouped' ? <FolderOpenOutlined /> : groups.find(group => group.id === selectedGroupId)?.thumbnailFilename ? <img src={`/api/groups/${selectedGroupId}/thumbnail`} alt="" /> : <FolderOpenOutlined />}</span><h1>{selectedGroupId === 'ungrouped' ? 'Uncategorized' : groups.find(group => group.id === selectedGroupId)?.name ?? 'Category'}</h1></div><Button className="new-project-button" icon={<FileAddOutlined />} onClick={() => setCreateOpen(true)}>New Project</Button></div><p>{visibleProjects.length} project{visibleProjects.length === 1 ? '' : 's'}</p></div></div><div className="home-view-switch" role="group" aria-label="Project view"><span>View</span><Button size="small" type={homeProjectView === "thumbnails" ? "primary" : "default"} aria-pressed={homeProjectView === "thumbnails"} onClick={() => setHomeProjectView("thumbnails")}>Thumbnails</Button><Button size="small" type={homeProjectView === "list" ? "primary" : "default"} aria-pressed={homeProjectView === "list"} onClick={() => setHomeProjectView("list")}>List</Button><Button size="small" type={homeProjectView === "icons" ? "primary" : "default"} aria-pressed={homeProjectView === "icons"} onClick={() => setHomeProjectView("icons")}>Icons</Button><label className="home-sort-control">Sort<Select size="small" aria-label="Sort projects" value={homeProjectSort} onChange={value => setHomeProjectSort(value)} options={[{ value: "newest", label: "Newest" }, { value: "alphabetical", label: "Alphabetical" }, { value: "modified", label: "Recently Modified" }]} /></label></div>{visibleProjects.length ? <div className={`project-grid project-grid-${homeProjectView}`}>{visibleProjects.map(item => <article className="project-card" key={item.id}><div className="project-card-media">{item.thumbnailFilename ? <img className="project-thumbnail" src={`/api/projects/${item.id}/thumbnail`} alt={`${item.name} thumbnail`} /> : <div className="project-card-icon"><span>{item.name}</span></div>}<Button className="open-project-overlay" type="primary" onClick={() => { setProject(item); setView('composer-pro'); }}>Open project</Button></div>{homeProjectView === "list" && <h2 className="project-card-list-title">{item.name}</h2>}<input ref={element => { thumbnailInputs.current[item.id] = element; }} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { void uploadThumbnail(item, event.target.files?.[0]); event.target.value = ''; }} /><Popover trigger="click" placement="bottomRight" content={<div className="project-card-settings"><Select size="small" aria-label={`Group for ${item.name}`} value={item.groupId ?? ""} onChange={value => void moveProject(item, value || null)} options={[{ value: "", label: "Ungrouped" }, ...groups.map(group => ({ value: group.id, label: group.name }))]} /><Button onClick={() => thumbnailInputs.current[item.id]?.click()}>{item.thumbnailFilename ? 'Change thumbnail' : 'Add thumbnail'}</Button><Button icon={<FolderOpenOutlined />} onClick={() => void openProjectFolder(item)}>Open folder</Button><Popconfirm title={`Delete "${item.name}"?`} description="This permanently deletes the app-managed project folder. The selected source folder will not be touched." okText="Delete project" okButtonProps={{ danger: true }} cancelText="Cancel" onConfirm={() => void deleteProject(item)}><Button danger icon={<DeleteOutlined />}>Delete</Button></Popconfirm></div>}><Button className="project-card-settings-button" type="text" icon={<SettingOutlined />} aria-label={`Settings for ${item.name}`} /></Popover></article>)}</div> : <div className="dashboard-empty"><h2>{projects.length ? 'No projects in this group' : 'No projects yet'}</h2><p>{projects.length ? 'Choose another group or move a project here.' : 'Create your first project to get started.'}</p></div>}</>}</section> : view === 'category-manager' ? <section className="project-manager-page category-manager-page"><header className="project-manager-header"><div><h1>Categories</h1><p>Create, rename, and remove categories for your projects.</p></div><Button type="primary" icon={<PlusOutlined />} onClick={() => setCategoryCreateOpen(true)}>New Category</Button></header><div className="category-manager-layout"><section className="category-manager-card category-manager-list-card"><div className="category-list-heading"><div><h2>Your categories</h2><p>{groups.length} categor{groups.length === 1 ? 'y' : 'ies'}</p></div></div><div className="category-manager-list">{groups.length ? groups.map(group => { const count = projects.filter(item => item.groupId === group.id).length; return <div className="category-manager-row" key={group.id}><input ref={element => { categoryThumbnailInputs.current[group.id] = element; }} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { void uploadCategoryThumbnail(group, event.target.files?.[0]); event.target.value = ''; }} /><div className="category-manager-thumbnail">{group.thumbnailFilename ? <img src={`/api/groups/${group.id}/thumbnail`} alt="" /> : <AppstoreOutlined />}</div><div className="category-manager-edit"><Input aria-label={`Category name for ${group.name}`} value={groupDrafts[group.id] ?? group.name} onChange={event => setGroupDrafts(current => ({ ...current, [group.id]: event.target.value }))} maxLength={60} /><span>{count} project{count === 1 ? '' : 's'}</span></div><Button className="category-thumbnail-button" onClick={() => categoryThumbnailInputs.current[group.id]?.click()}>{group.thumbnailFilename ? 'Change thumbnail' : 'Add thumbnail'}</Button><Button disabled={!((groupDrafts[group.id] ?? group.name).trim()) || (groupDrafts[group.id] ?? group.name).trim() === group.name} onClick={() => void renameGroup(group)}>Save</Button><Popconfirm title={`Delete “${group.name}”? Projects in it will become uncategorized.`} okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => void deleteGroup(group)}><Button danger>Delete</Button></Popconfirm></div>; }) : <div className="group-manager-empty">No categories yet. Create your first one above.</div>}</div></section></div></section>: view === 'project-manager' ? <section className="project-manager-page"><div className="project-manager-header"><div><h1>Project Manager</h1><p>Drag projects between groups. Each group lists the projects assigned to it.</p></div><div><Button onClick={() => setView('home')}>Back to projects</Button><Button type="primary" onClick={() => setView('category-manager')}>Manage Categories</Button></div></div><div className="project-manager-columns"><section className="manager-groups-pane"><h2>Groups</h2>{groups.length ? groups.map(group => { const members = projects.filter(item => item.groupId === group.id); return <article key={group.id} className={`manager-group-drop ${managerDragProjectId ? 'ready' : ''}`} onDragOver={event => event.preventDefault()} onDrop={event => handleManagerDrop(event, group.id)}><header><strong>{group.name}</strong><span>{members.length} project{members.length === 1 ? '' : 's'}</span></header>{members.length ? <div className="manager-project-list">{members.map(item => <article key={item.id} className={`manager-project-row ${managerDragProjectId === item.id ? 'dragging' : ''}`} draggable onDragStart={event => { event.dataTransfer.setData('text/plain', item.id); event.dataTransfer.effectAllowed = 'move'; setManagerDragProjectId(item.id); }} onDragEnd={() => setManagerDragProjectId(null)}><span className="manager-drag-grip" aria-hidden="true">⠿</span><strong>{item.name}</strong><Button size="small" onClick={() => { setProject(item); setView('composer-pro'); }}>Open</Button></article>)}</div> : <div className="manager-drop-hint">Drop projects here</div>}</article>; }) : <div className="manager-drop-hint">No groups yet. Create a group to start organizing projects.</div>}</section><section className={`manager-ungrouped-pane ${managerDragProjectId ? 'ready' : ''}`} onDragOver={event => event.preventDefault()} onDrop={event => handleManagerDrop(event, null)}><h2>Ungrouped projects <span>{projects.filter(item => !item.groupId).length}</span></h2><p>Drag projects from here into a group.</p>{projects.filter(item => !item.groupId).length ? <div className="manager-project-list">{projects.filter(item => !item.groupId).map(item => <article key={item.id} className={`manager-project-row ${managerDragProjectId === item.id ? 'dragging' : ''}`} draggable onDragStart={event => { event.dataTransfer.setData('text/plain', item.id); event.dataTransfer.effectAllowed = 'move'; setManagerDragProjectId(item.id); }} onDragEnd={() => setManagerDragProjectId(null)}><span className="manager-drag-grip" aria-hidden="true">⠿</span><strong>{item.name}</strong><Button size="small" onClick={() => { setProject(item); setView('composer-pro'); }}>Open</Button></article>)}</div> : <div className="manager-drop-hint">No ungrouped projects</div>}</section></div></section> : !project ? <section className="project-empty"><h1>Select a project</h1><Button onClick={() => setView('home')}>Back to Home</Button></section> : view === 'project' ? <section className="dashboard"><div className="dashboard-intro"><div><h1>{project.name}</h1><p>Choose a tool for this project.</p></div><span className="project-path-label">{project.folderPath}</span></div><div className="tool-grid"><button className="tool-card" onClick={() => setView('builder')}><span className="tool-icon">{`{ }`}</span><strong>JSON Builder</strong><span>Match images to narration and export scene mappings.</span><span className="tool-open">Open builder →</span></button><button className="tool-card" onClick={() => setView('composer')}><span className="tool-icon">▶</span><strong>Video Composer</strong><span>Arrange shared scenes and prepare your video project.</span><span className="tool-open">Open composer →</span></button><button className="tool-card tool-card-pro" onClick={() => setView('composer-pro')}><span className="tool-icon">✦</span><strong>Video Composer Pro</strong><span>Open the advanced composition workspace for this project.</span><span className="tool-open">Open Pro composer →</span></button></div></section> : <>{view !== 'composer-pro' && <div className="project-location">{project.folderPath}</div>}{view === 'builder' && <div className="script-panel"><Collapse items={[{ key: 'script', label: <span className="script-heading"><strong>Project script</strong><span>Saved automatically with this project</span></span>, children: <Input.TextArea value={script} onChange={event => setScript(event.target.value)} placeholder="Write or paste your project script here…" autoSize={{ minRows: 6, maxRows: 20 }} showCount /> }]} /></div>}{view === 'composer-pro' && <>{generatedScenes && <section className="generated-timeline" aria-label="Generated scene timeline"><div className="timeline-heading"><div><strong>Scene timeline</strong><span>{generatedScenes.length} scene{generatedScenes.length === 1 ? '' : 's'} in JSON order</span></div><div className="timeline-heading-actions"><span className="timeline-note">Scene timing is applied from the SRT during export.</span><label className="timeline-transition-label">Global transition <Select size="small" value={transition} onChange={value => setTransition(value)} options={[{ value: 'cut', label: 'Cut' }, { value: 'crossfade', label: 'Crossfade' }, { value: 'dissolve', label: 'Dissolve' }, { value: 'wipeleft', label: 'Wipe left' }, { value: 'wiperight', label: 'Wipe right' }, { value: 'slideleft', label: 'Slide left' }, { value: 'slideright', label: 'Slide right' }, { value: 'circleopen', label: 'Circle reveal' }]} style={{ width: 140 }} /></label><Checkbox checked={burnCaptions} onChange={event => setBurnCaptions(event.target.checked)}>Burn captions</Checkbox><Button type="primary" icon={<DownloadOutlined />} loading={exporting} onClick={() => void exportVideo()}>Export</Button></div></div>{generatedScenes.length ? <div className="timeline-track">{generatedScenes.map((scene, index) => { const asset = assetByFilename.get(scene.image); const previousScene = generatedScenes[index - 1]; const showAsset = index === 0 || previousScene?.image !== scene.image; return <article className="timeline-scene" key={`${scene.id}-${index}`}><div className="timeline-scene-head"><span>SCENE {String(index + 1).padStart(2, '0')}</span><span>{index === 0 ? 'START' : `+${String(index).padStart(2, '0')}`}</span></div>{asset && showAsset ? <img src={asset.previewUrl} alt={scene.image} /> : <div className="timeline-missing">{asset ? 'Same video as previous scene' : 'Image not found'}</div>}<strong title={scene.image || 'No image assigned'}>{scene.image || 'No image assigned'}</strong><p>{scene.startPhrase || 'No start phrase'}</p></article>; })}</div> : <div className="timeline-empty">No scene mappings found. Import a scenes.json file, then generate scenes.</div>}</section>}</>}<section className={`workspace ${view === 'composer-pro' ? 'workspace-pro' : ''}`}>
        <aside className={`panel ${view === 'composer-pro' && !assetsPanelOpen ? 'assets-panel-collapsed' : ''}`}>
          {view === 'composer-pro' && <button type="button" className="pro-assets-toggle" aria-expanded={assetsPanelOpen} onClick={() => setAssetsPanelOpen(open => !open)}><span>Source &amp; assets</span>{assetsPanelOpen ? <DownOutlined /> : <RightOutlined />}</button>}
          <div className="library-content"><div className="import-library-actions">{view === 'composer-pro' ? <><div className="source-folder-buttons"><Button type="primary" onClick={() => void chooseSourceFolder()}>Choose Source Folder</Button><Button aria-label="Refresh source folder" title="Refresh source folder" icon={<ReloadOutlined />} loading={refreshingSource} onClick={() => void refreshSourceFolder()} /><span className="pro-project-path" title={sourceFolder || 'No source folder selected'}>{sourceFolder || 'No source folder selected'}</span></div><input ref={element => { if (element) element.setAttribute('webkitdirectory', ''); setFolderInput(element); }} hidden type="file" multiple onChange={event => { void importFolder(event.target.files); event.target.value = ''; }} /><section className="pro-script-panel"><button type="button" className="pro-script-toggle" aria-expanded={scriptPanelOpen} onClick={() => setScriptPanelOpen(open => !open)}><span>Numbered script</span>{scriptPanelOpen ? <DownOutlined /> : <RightOutlined />}</button>{scriptPanelOpen && <div className="pro-script-content"><div className="pro-script-input"><Input.TextArea id="pro-numbered-script" value={proScriptInput} onChange={event => setProScriptInput(event.target.value)} placeholder={'Paste the numbered script here, including image filenames and narration phrases.\n\n1. **paul-castellano-01.png**\\\n   Gunfire erupted outside a Manhattan steakhouse.'} autoSize={{ minRows: 7, maxRows: 15 }} /><div className="pro-script-actions"><Popconfirm title="Load numbered-script.txt?" description="This will replace the text currently in the editor." okText="Load" cancelText="Cancel" onConfirm={() => void loadProScript()}><Button icon={<FolderOpenOutlined />}>Load</Button></Popconfirm><Popconfirm title="Save the numbered script?" description="This will overwrite numbered-script.txt in the selected source folder." okText="Save" cancelText="Cancel" onConfirm={() => void saveProScript()}><Button icon={<SaveOutlined />}>Save</Button></Popconfirm><Button icon={<AudioOutlined />} loading={transcribing} disabled={!narrationFile} onClick={openTranscriptionModal}>Transcribe MP3</Button><Button type="primary" icon={<FileAddOutlined />} onClick={parseProScript}>Parse</Button></div></div></div>}</section></> : <><Button type="primary" onClick={() => assetsInput?.click()}>Import Assets</Button><input ref={setAssetsInput} hidden type="file" multiple accept=".mp3,.srt,.json,application/json,audio/mpeg,application/x-subrip" onChange={event => { void importAssets(event.target.files); event.target.value = ''; }} /></>}</div><div className="import-file-list">{narrationFile && <div>Audio <strong>{narrationFile}</strong></div>}{srtFile && <div>Subtitles <strong>{srtFile}</strong></div>}{(savedJsonFile || importedJsonFile) && <div>Scene mappings <strong>{savedJsonFile || importedJsonFile}</strong>{importedJsonFile && !savedJsonFile && <span className="file-status">Imported</span>}{savedJsonFile && <Popconfirm title="Delete saved JSON?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => void deleteSavedJson()}><Button type="text" danger size="small" aria-label="Delete saved JSON" icon={<DeleteOutlined />} /></Popconfirm>}</div>}</div>{view === 'composer-pro' ? <Collapse size="small" defaultActiveKey={['outro']} items={[{ key: 'outro', label: 'Outro', children: <section className="pro-outro-settings"><div className="pro-outro-heading"><span>{outroVideoFile ? "A black screen plays before the outro MP4." : "Plays after the main slides and black pause."}</span></div>{!outroVideoFile && <><label className="pro-outro-field">Outro image<Select size="small" allowClear placeholder="Select an image" value={outroImage || undefined} onChange={value => setOutroImage(value ?? "")} options={assets.map(asset => ({ value: asset.filename, label: asset.filename }))} /></label><div className="pro-outro-image-picker"><Button size="small" icon={<FolderOpenOutlined />} onClick={() => outroImageInput.current?.click()}>Choose from computer</Button><input ref={outroImageInput} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { void importOutroImage(event.target.files?.[0]); event.target.value = ""; }} /></div><div className="pro-outro-audio"><span>Outro audio</span><div><Button size="small" icon={<FileAddOutlined />} onClick={() => outroAudioInput.current?.click()}>{outroAudioFile ? "Replace audio" : "Choose MP3"}</Button><input ref={outroAudioInput} hidden type="file" accept=".mp3,audio/mpeg" onChange={event => { void importOutroAudio(event.target.files?.[0]); event.target.value = ""; }} />{outroAudioFile && <strong title={outroAudioFile}>{outroAudioFile}</strong>}</div></div><div className="pro-outro-timings"><label>Black pause<InputNumber size="small" min={0} max={10} step={0.25} precision={2} value={outroGapDuration} onChange={value => setOutroGapDuration(Number(value ?? 1))} addonAfter="s" /></label><label>Outro duration<InputNumber size="small" min={0.5} max={120} step={0.5} value={outroDuration ?? undefined} placeholder="Audio length" onChange={value => setOutroDuration(value === null ? null : Number(value))} addonAfter="s" /></label></div><span className="pro-outro-help">Leave duration empty to match the audio. The image stays up until the audio finishes.</span></>}{outroVideoFile && <div className="pro-outro-timings"><label>Black pause before outro<InputNumber size="small" min={0} max={10} step={0.25} precision={2} value={outroGapDuration} onChange={value => setOutroGapDuration(Number(value ?? 1))} addonAfter="s" /></label></div>}<div className="pro-outro-audio"><span>Outro video</span><div><Button size="small" icon={<FileAddOutlined />} onClick={() => outroVideoInput.current?.click()}>{outroVideoFile ? "Replace MP4" : "Choose MP4"}</Button><input ref={outroVideoInput} hidden type="file" accept=".mp4,video/mp4" onChange={event => { void importOutroVideo(event.target.files?.[0]); event.target.value = ""; }} />{outroVideoFile && <strong title={outroVideoFile}>{outroVideoFile}</strong>}</div></div>{(outroImage || outroAudioFile || outroVideoFile) && <Button type="text" danger size="small" onClick={() => void removeOutro()}>Remove outro</Button>}</section> }]} /> : null}<Collapse size="small" defaultActiveKey={['images']} items={[{ key: 'images', label: `Images (${assets.filter(asset => /\.(png|jpe?g|webp)$/i.test(asset.filename)).length})`, children: <ImageLibrary assets={assets} onAdded={addAssets} onDelete={asset => void deleteAsset(asset)} projectId={project.id} hideImport={view === 'composer-pro'} /> }]} /></div>
        </aside>

        <section className="panel scene-panel">
          <div className="panel-header scene-header"><div><div className="panel-title">Scene editor</div><div className="panel-caption">Arrange visuals and match them to narration</div></div><div className="scene-controls">{view === 'composer-pro' && <><div className="scene-layout-toggle" role="group" aria-label="Scene layout"><Button size="small" type={sceneLayout === 'vertical' ? 'primary' : 'default'} aria-pressed={sceneLayout === 'vertical'} onClick={() => setSceneLayout('vertical')}>Vertical</Button><Button size="small" type={sceneLayout === 'horizontal' ? 'primary' : 'default'} aria-pressed={sceneLayout === 'horizontal'} onClick={() => setSceneLayout('horizontal')}>Horizontal</Button><Button size="small" type={sceneLayout === 'thumbnails' ? 'primary' : 'default'} aria-pressed={sceneLayout === 'thumbnails'} onClick={() => setSceneLayout('thumbnails')}>Thumbnails</Button></div><Button icon={<DownloadOutlined />} onClick={exportFile}>Export JSON</Button></>}{view !== 'composer-pro' && <label className="transition-label">Transition <Select size="small" value={transition} onChange={value => setTransition(value)} options={[{ value: 'cut', label: 'Cut' }, { value: 'crossfade', label: 'Crossfade' }, { value: 'dissolve', label: 'Dissolve' }, { value: 'wipeleft', label: 'Wipe left' }, { value: 'wiperight', label: 'Wipe right' }, { value: 'slideleft', label: 'Slide left' }, { value: 'slideright', label: 'Slide right' }, { value: 'circleopen', label: 'Circle reveal' }]} style={{ width: 140 }} /></label>}<span className="asset-count">{scenes.length} scenes</span><Button type="primary" icon={<PlusOutlined />} onClick={() => setScenes((current) => [...current, { id: newId(), image: '', startPhrase: '' }])}>Add scene</Button></div></div>
          <div className={`scene-scroll ${view === 'composer-pro' && sceneLayout === 'horizontal' ? 'scene-scroll-horizontal' : ''} ${view === 'composer-pro' && sceneLayout === 'thumbnails' ? 'scene-scroll-thumbnails' : ''}`}><SortableContext items={scenes.map((scene) => scene.id)} strategy={view === 'composer-pro' && sceneLayout === 'horizontal' ? horizontalListSortingStrategy : view === 'composer-pro' && sceneLayout === 'thumbnails' ? rectSortingStrategy : verticalListSortingStrategy}><div className={`scene-stack ${view === 'composer-pro' && sceneLayout === 'horizontal' ? 'scene-stack-horizontal' : ''} ${view === 'composer-pro' && sceneLayout === 'thumbnails' ? 'scene-stack-thumbnails' : ''}`}>
            {scenes.map((scene, index) => <SceneRow key={scene.id} scene={scene} index={index} asset={assetByFilename.get(scene.image)} thumbnailMode={view === 'composer-pro' && sceneLayout === 'thumbnails' ? 'thumbnails' : undefined} timingMode={view === 'composer-pro' ? timingMode : 'narration'} onPhrase={(value) => update(scene.id, { startPhrase: value })} onCaptionToggle={(value) => update(scene.id, { includeCaption: value })} onZoomToggle={(value) => update(scene.id, { zoom: value })} onZoomDirection={(value) => update(scene.id, { zoomDirection: value })} onDuration={(value) => update(scene.id, { duration: value })} onDelete={() => setScenes((current) => current.filter((item) => item.id !== scene.id))} />)}
          </div></SortableContext></div>
          <div className="scene-footer"><span className="footer-note">{view === 'composer-pro' && sceneLayout === 'horizontal' ? 'Scroll horizontally; drag scenes to reorder' : view === 'composer-pro' && sceneLayout === 'thumbnails' ? 'Phrases are available on each thumbnail tooltip' : 'Scene order determines playback sequence'}</span><span className="status-line">{scenes.length} mappings</span></div>
        </section>

        {view === 'builder' && <section className="panel json-panel">
          <div className="panel-header json-header"><div><div className="panel-title">JSON preview</div><div className="panel-caption">Your scene mapping updates as you edit</div></div><div className="json-actions"><Button onClick={() => void saveJsonToProject()}>Save JSON</Button><Button icon={<CopyOutlined />} onClick={() => void copyJson()}>Copy JSON</Button></div></div>
          <div className="json-content">
            {(missingOnImport.length > 0 || issues.length > 0) && <div className="warning-list">
              {missingOnImport.map((filename) => <span className="warning-chip error" key={filename}>Missing image: {filename}</span>)}
              {issues.filter((issue) => issue.kind !== 'missing').map((issue, index) => <span key={`${issue.kind}-${issue.index}-${index}`} className={`warning-chip ${issue.kind === 'empty' ? 'error' : ''}`}>Scene {issue.index + 1}: {issue.message}</span>)}
              {issues.filter((issue) => issue.kind === 'missing').map((issue) => <span key={`missing-${issue.index}`} className="warning-chip error">Scene {issue.index + 1}: image not assigned</span>)}
            </div>}
            <pre className="json-preview">{json}</pre>
          </div>
        </section>}
      </section></>}
      <DragOverlay zIndex={4000}>{dragAsset && <div className="drag-image-overlay"><img src={dragAsset.previewUrl} alt={dragAsset.filename} /><span>{dragAsset.filename}</span></div>}</DragOverlay>
    </DndContext>
  </main>;
}
