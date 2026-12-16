'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Collapse, Input, message, Modal, Popconfirm, Progress, Select } from 'antd';
import { CopyOutlined, DeleteOutlined, DownloadOutlined, FileAddOutlined, FolderOpenOutlined, PlusOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { DndContext, DragOverlay, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable';
import ImageLibrary from './ImageLibrary';
import SceneRow from './SceneRow';
import { exportMappings, parseMappings } from '@/lib/jsonUtils';
import { validateScenes } from '@/lib/validation';
import type { EditorScene, ImageAsset } from '@/types/scene';
import type { Project } from '@/lib/projects';

const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

export default function SceneBuilder() {
  const [scenes, setScenes] = useState<EditorScene[]>([{ id: 'scene-initial', image: '', startPhrase: '', includeCaption: true }]);
  const [transition, setTransition] = useState('cut');
  const [script, setScript] = useState('');
  const [assets, setAssets] = useState<ImageAsset[]>([]);
  const [dragAsset, setDragAsset] = useState<ImageAsset | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [projectName, setProjectName] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'home' | 'project' | 'builder' | 'composer'>('home');
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [narrationFile, setNarrationFile] = useState('');
  const [srtFile, setSrtFile] = useState('');
  const [savedJsonFile, setSavedJsonFile] = useState('');
  const [assetsInput, setAssetsInput] = useState<HTMLInputElement | null>(null);
  const thumbnailInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const loadedProjectId = useRef<string | null>(null);
  const [messageApi, contextHolder] = message.useMessage();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const assetByFilename = useMemo(() => new Map(assets.map((asset) => [asset.filename, asset])), [assets]);
  const missingOnImport = useMemo(() => [...new Set(scenes.map((scene) => scene.image).filter((filename) => filename && !assetByFilename.has(filename)))], [scenes, assetByFilename]);
  const issues = useMemo(() => validateScenes(scenes), [scenes]);
  const json = useMemo(() => exportMappings(scenes), [scenes]);

  useEffect(() => { void fetch('/api/projects').then(r => r.json()).then((items: Project[]) => { setProjects(items); if (items.length) setProject(items[0]); }).finally(() => setLoading(false)); }, []);
  useEffect(() => {
    loadedProjectId.current = null;
    if (!project) { setScenes([]); setAssets([]); return; }
    let cancelled = false;
    Promise.all([fetch(`/api/projects/${project.id}/scenes`).then(r => r.json()), fetch(`/api/images?projectId=${project.id}`).then(r => r.json()), fetch(`/api/projects/${project.id}/audio?info=1`).then(r => r.json()), fetch(`/api/projects/${project.id}/srt?info=1`).then(r => r.json()), fetch(`/api/projects/${project.id}/mappings`).then(r => r.json())]).then(([saved, files, audio, srt, mappings]) => {
      if (cancelled) return;
      setScenes(saved.scenes.length ? saved.scenes : [{ id: newId(), image: '', startPhrase: '', includeCaption: true }]);
      setScript(saved.script ?? '');
      setTransition(saved.transition ?? 'cut');
      setNarrationFile(audio.filename ?? '');
      setSrtFile(srt.filename ?? '');
      setSavedJsonFile(mappings.filename ?? '');
      setAssets((files as string[]).map(filename => ({ id: filename, filename, previewUrl: `/api/images?projectId=${encodeURIComponent(project.id)}&filename=${encodeURIComponent(filename)}` })));
      loadedProjectId.current = project.id;
    });
    return () => { cancelled = true; };
  }, [project]);
  useEffect(() => {
    if (!project || loadedProjectId.current !== project.id) return;
    const timer = setTimeout(() => { void fetch(`/api/projects/${project.id}/scenes`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenes, script, transition }) }); }, 500);
    return () => clearTimeout(timer);
  }, [project, scenes, script, transition]);

  async function createNewProject() {
    try { const response = await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: projectName }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error); setProjects(current => [result, ...current]); setProject(result); setProjectName(''); setCreateOpen(false); }
    catch (error) { messageApi.error(error instanceof Error ? error.message : 'Could not create project.'); }
  }

  async function uploadThumbnail(item: Project, file?: File) {
    if (!file) return;
    const form = new FormData(); form.append('file', file);
    const response = await fetch(`/api/projects/${item.id}/thumbnail`, { method: 'POST', body: form });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Could not save thumbnail.'); return; }
    setProjects(current => current.map(projectItem => projectItem.id === item.id ? { ...projectItem, thumbnailFilename: result.filename } : projectItem));
  }

  async function openProjectFolder(item: Project) {
    const response = await fetch(`/api/projects/${item.id}/open-folder`, { method: 'POST' });
    if (!response.ok) messageApi.error('Could not open project folder.');
  }

  function update(id: string, change: Partial<EditorScene>) { setScenes((current) => current.map((scene) => scene.id === id ? { ...scene, ...change } : scene)); }
  function addAssets(added: ImageAsset[]) { setAssets((current) => [...new Map([...current, ...added].map((asset) => [asset.filename, asset])).values()].sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }))); }
  async function deleteAsset(asset: ImageAsset) {
    if (!project) return;
    const query = new URLSearchParams({ projectId: project.id, filename: asset.filename });
    const response = await fetch(`/api/images?${query}`, { method: 'DELETE' });
    if (!response.ok) { const result = await response.json(); messageApi.error(result.error ?? 'Image could not be deleted.'); return; }
    setAssets(current => current.filter(item => item.filename !== asset.filename));
    setScenes(current => current.map(scene => scene.image === asset.filename ? { ...scene, image: '' } : scene));
    messageApi.success('Image deleted.');
  }

  function onDragEnd(event: DragEndEvent) {
    setDragAsset(null);
    const { active, over } = event;
    if (!over) return;
    if (active.data.current?.type === 'image' && (over.data.current?.type === 'image-target' || over.data.current?.type === 'scene')) {
      const id = String(over.data.current.sceneId); const filename = String(active.data.current.filename);
      update(id, { image: filename }); return;
    }
    if (active.data.current?.type === 'scene' && (over.data.current?.type === 'scene' || over.data.current?.type === 'image-target')) {
      const targetId = String(over.data.current.sceneId);
      setScenes((current) => { const from = current.findIndex((scene) => scene.id === active.id); const to = current.findIndex((scene) => scene.id === targetId); return from < 0 || to < 0 ? current : arrayMove(current, from, to); });
    }
  }

  function onDragStart(event: DragStartEvent) {
    if (event.active.data.current?.type === 'image') {
      const filename = String(event.active.data.current.filename);
      setDragAsset(assets.find(asset => asset.filename === filename) ?? null);
    }
  }

  async function importJson(file?: File) {
    if (!file) return;
    try {
      const imported = parseMappings(JSON.parse(await file.text()));
      setScenes(imported.map((scene) => ({ ...scene, id: newId() })));
      messageApi.success(`Imported ${imported.length} scene${imported.length === 1 ? '' : 's'}.`);
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Could not read this JSON file.'); }
  }

  function exportFile() {
    if (issues.some((issue) => issue.kind === 'missing' || issue.kind === 'empty')) { messageApi.error('Add an image and narration phrase to every scene before exporting.'); return; }
    if (missingOnImport.length) { messageApi.error('Reconnect all missing images before exporting.'); return; }
    const blob = new Blob([json], { type: 'application/json' }); const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'scenes.json'; anchor.click(); URL.revokeObjectURL(url);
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
  }

  async function deleteSavedJson() {
    if (!project) return;
    const response = await fetch(`/api/projects/${project.id}/mappings`, { method: 'DELETE' });
    if (!response.ok) { messageApi.error('Could not delete saved JSON.'); return; }
    setSavedJsonFile(''); messageApi.success('Saved JSON deleted.');
  }

  async function exportVideo() {
    if (!project || !assets.length) {
      messageApi.error('Import at least one image before exporting video.');
      return;
    }
    try {
      setExporting(true); setExportProgress(0);
      const response = await fetch(`/api/projects/${project.id}/export-video`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ images: assets.map(asset => asset.filename), scenes, captions: burnCaptions }) });
      const started = await response.json();
      if (!response.ok) throw new Error(started.error ?? 'Video export failed.');
      let status: { status: string; progress: number; error?: string } = { status: 'running', progress: 0 };
      let displayedProgress = 0;
      while (status.status === 'running') {
        await new Promise(resolve => setTimeout(resolve, 500));
        const result = await fetch(`/api/projects/${project.id}/export-video?jobId=${encodeURIComponent(started.jobId)}`);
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
      const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${project.name.replace(/[^a-z0-9-_]+/gi, '-')}.mp4`; anchor.click(); URL.revokeObjectURL(url);
      messageApi.success('Video exported as MP4.');
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Video export failed.'); }
    finally { setExporting(false); }
  }

  async function importNarration(file?: File) {
    if (!project || !file) return;
    const body = new FormData(); body.append('file', file);
    const response = await fetch(`/api/projects/${project.id}/audio`, { method: 'POST', body });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'Narration upload failed.'); return; }
    setNarrationFile(result.filename); messageApi.success('Narration MP3 saved to this project.');
  }

  async function importSrt(file?: File) {
    if (!project || !file) return;
    const body = new FormData(); body.append('file', file);
    const response = await fetch(`/api/projects/${project.id}/srt`, { method: 'POST', body });
    const result = await response.json();
    if (!response.ok) { messageApi.error(result.error ?? 'SRT import failed.'); return; }
    setSrtFile(result.filename); messageApi.success('SRT saved to this project.');
  }

  async function importAssets(files: FileList | null) {
    if (!files) return;
    for (const file of Array.from(files)) {
      const extension = file.name.split('.').pop()?.toLowerCase();
      if (['png', 'jpg', 'jpeg', 'webp'].includes(extension ?? '')) {
        if (!project) continue;
        const body = new FormData(); body.append('file', file); body.append('projectId', project.id);
        const response = await fetch('/api/images', { method: 'POST', body }); const result = await response.json();
        if (!response.ok) { messageApi.error(result.error ?? `Could not import ${file.name}.`); continue; }
        addAssets([{ id: result.filename, filename: result.filename, previewUrl: result.previewUrl }]);
      } else if (extension === 'mp3') await importNarration(file);
      else if (extension === 'srt') await importSrt(file);
      else if (extension === 'json') await importJson(file);
      else messageApi.warning(`Unsupported file: ${file.name}`);
    }
  }

  return <main className="app-shell">
    {contextHolder}
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><VideoCameraOutlined /></div>{view !== 'composer' && <div><div className="brand-name">{view === 'home' ? 'Home' : view === 'project' ? project?.name ?? 'Project' : 'JSON Builder'}</div><div className="brand-sub">Video Builder · Phase 1</div></div>}{view !== 'home' && <Button onClick={() => setView(view === 'builder' || view === 'composer' ? 'project' : 'home')}>{view === 'builder' || view === 'composer' ? 'Project dashboard' : 'Home'}</Button>}</div>
      <div className="toolbar-actions">
        {(view === 'builder' || view === 'composer') && projects.length > 0 && <div className="project-switcher"><label htmlFor="project-select">Project</label><select id="project-select" aria-label="Current project" value={project?.id ?? ''} onChange={(e) => setProject(projects.find(p => p.id === e.target.value) ?? null)}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
        {view === 'home' && <Button className="new-project-button" onClick={() => setCreateOpen(true)}><FileAddOutlined /> New Project</Button>}
        {view === 'builder' && <Button type="primary" icon={<DownloadOutlined />} onClick={exportFile}>Export JSON</Button>}
    {view === 'composer' && <><Checkbox checked={burnCaptions} onChange={event => setBurnCaptions(event.target.checked)}>Burn captions</Checkbox><Button type="primary" icon={<DownloadOutlined />} loading={exporting} onClick={() => void exportVideo()}>Export Video</Button></>}
      </div>
    </header>
    <Modal title="Create a new project" open={createOpen} okText="Create project" onOk={() => void createNewProject()} onCancel={() => { setCreateOpen(false); setProjectName(''); }} okButtonProps={{ disabled: !projectName.trim() }}>
      <p>Creates Images, Audio, Script, and SRT folders for this project.</p>
      <Input autoFocus value={projectName} onChange={e => setProjectName(e.target.value)} onPressEnter={() => void createNewProject()} placeholder="Project name" maxLength={80} />
    </Modal>
    <Modal title="Exporting video" open={exporting} footer={null} closable={false} maskClosable={false}><p>FFmpeg is encoding your video.</p><Progress percent={exportProgress} status="active" /></Modal>

    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      {loading ? <div className="project-empty">Loading projects…</div> : view === 'home' ? <section className="dashboard"><div className="dashboard-intro"><div><h1>Projects</h1><p>Open a project to continue building your video.</p></div></div>{projects.length ? <div className="project-grid">{projects.map(item => <article className="project-card" key={item.id}><div className="project-card-media">{item.thumbnailFilename ? <img className="project-thumbnail" src={`/api/projects/${item.id}/thumbnail`} alt={`${item.name} thumbnail`} /> : <div className="project-card-icon"><VideoCameraOutlined /></div>}<Button className="open-project-overlay" type="primary" onClick={() => { setProject(item); setView('project'); }}>Open project</Button></div><h2>{item.name}</h2><input ref={element => { thumbnailInputs.current[item.id] = element; }} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { void uploadThumbnail(item, event.target.files?.[0]); event.target.value = ''; }} /><div className="project-card-actions"><Button onClick={() => thumbnailInputs.current[item.id]?.click()}>{item.thumbnailFilename ? 'Change thumbnail' : 'Add thumbnail'}</Button><Button icon={<FolderOpenOutlined />} onClick={() => void openProjectFolder(item)}>Open folder</Button></div></article>)}</div> : <div className="dashboard-empty"><h2>No projects yet</h2><p>Create your first project to get started.</p></div>}</section> : !project ? <section className="project-empty"><h1>Select a project</h1><Button onClick={() => setView('home')}>Back to Home</Button></section> : view === 'project' ? <section className="dashboard"><div className="dashboard-intro"><div><h1>{project.name}</h1><p>Choose a tool for this project.</p></div><span className="project-path-label">{project.folderPath}</span></div><div className="tool-grid"><button className="tool-card" onClick={() => setView('builder')}><span className="tool-icon">{`{ }`}</span><strong>JSON Builder</strong><span>Match images to narration and export scene mappings.</span><span className="tool-open">Open builder →</span></button><button className="tool-card" onClick={() => setView('composer')}><span className="tool-icon">▶</span><strong>Video Composer</strong><span>Arrange shared scenes and prepare your video project.</span><span className="tool-open">Open composer →</span></button></div></section> : <><div className="project-location">{project.folderPath}</div>{view === 'builder' && <div className="script-panel"><Collapse items={[{ key: 'script', label: <span className="script-heading"><strong>Project script</strong><span>Saved automatically with this project</span></span>, children: <Input.TextArea value={script} onChange={event => setScript(event.target.value)} placeholder="Write or paste your project script here…" autoSize={{ minRows: 6, maxRows: 20 }} showCount /> }]} /></div>}<section className="workspace">
        <aside className="panel">
          <div className="library-content"><div className="import-library-actions"><Button type="primary" onClick={() => assetsInput?.click()}>Import Assets</Button><input ref={setAssetsInput} hidden type="file" multiple accept=".mp3,.srt,.json,application/json,audio/mpeg,application/x-subrip" onChange={event => { void importAssets(event.target.files); event.target.value = ''; }} /></div><div className="import-file-list">{narrationFile && <div>Audio <strong>{narrationFile}</strong></div>}{srtFile && <div>Subtitles <strong>{srtFile}</strong></div>}{savedJsonFile && <div>Scene mappings <strong>{savedJsonFile}</strong><Popconfirm title="Delete saved JSON?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => void deleteSavedJson()}><Button type="text" danger size="small" aria-label="Delete saved JSON" icon={<DeleteOutlined />} /></Popconfirm></div>}</div><ImageLibrary assets={assets} onAdded={addAssets} onDelete={asset => void deleteAsset(asset)} projectId={project.id} /></div>
        </aside>

        <section className="panel scene-panel">
          <div className="panel-header scene-header"><div><div className="panel-title">Scene editor</div><div className="panel-caption">Arrange visuals and match them to narration</div></div><div className="scene-controls"><label className="transition-label">Transition <Select size="small" value={transition} onChange={value => setTransition(value)} options={[{ value: 'cut', label: 'Cut' }, { value: 'crossfade', label: 'Crossfade' }, { value: 'dissolve', label: 'Dissolve' }, { value: 'wipeleft', label: 'Wipe left' }, { value: 'wiperight', label: 'Wipe right' }, { value: 'slideleft', label: 'Slide left' }, { value: 'slideright', label: 'Slide right' }, { value: 'circleopen', label: 'Circle reveal' }]} style={{ width: 140 }} /></label><span className="asset-count">{scenes.length} scenes</span><Button type="primary" icon={<PlusOutlined />} onClick={() => setScenes((current) => [...current, { id: newId(), image: '', startPhrase: '' }])}>Add scene</Button></div></div>
          <div className="scene-scroll"><SortableContext items={scenes.map((scene) => scene.id)} strategy={verticalListSortingStrategy}><div className="scene-stack">
            {scenes.map((scene, index) => <SceneRow key={scene.id} scene={scene} index={index} asset={assetByFilename.get(scene.image)} onPhrase={(value) => update(scene.id, { startPhrase: value })} onCaptionToggle={(value) => update(scene.id, { includeCaption: value })} onDelete={() => setScenes((current) => current.filter((item) => item.id !== scene.id))} />)}
          </div></SortableContext></div>
          <div className="scene-footer"><span className="footer-note">Scene order determines playback sequence</span><span className="status-line">{scenes.length} mappings</span></div>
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
