'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Modal, message } from 'antd';
import { CopyOutlined, DownloadOutlined, FileAddOutlined, PlusOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable';
import ImageLibrary from './ImageLibrary';
import SceneRow from './SceneRow';
import { exportMappings, parseMappings } from '@/lib/jsonUtils';
import { validateScenes } from '@/lib/validation';
import type { EditorScene, ImageAsset } from '@/types/scene';

const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

export default function SceneBuilder() {
  const [scenes, setScenes] = useState<EditorScene[]>([{ id: 'scene-initial', image: '', startPhrase: '' }]);
  const [assets, setAssets] = useState<ImageAsset[]>([]);
  const [importInput, setImportInput] = useState<HTMLInputElement | null>(null);
  const [messageApi, contextHolder] = message.useMessage();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const assetByFilename = useMemo(() => new Map(assets.map((asset) => [asset.filename, asset])), [assets]);
  const missingOnImport = useMemo(() => [...new Set(scenes.map((scene) => scene.image).filter((filename) => filename && !assetByFilename.has(filename)))], [scenes, assetByFilename]);
  const issues = useMemo(() => validateScenes(scenes), [scenes]);
  const json = useMemo(() => exportMappings(scenes), [scenes]);

  useEffect(() => {
    fetch('/api/images').then((response) => response.json()).then((files: string[]) => setAssets(files.map((filename) => ({ id: filename, filename, previewUrl: `/images/${encodeURIComponent(filename)}` })))).catch(() => undefined);
  }, []);

  function update(id: string, change: Partial<EditorScene>) { setScenes((current) => current.map((scene) => scene.id === id ? { ...scene, ...change } : scene)); }
  function addAssets(added: ImageAsset[]) { setAssets((current) => [...new Map([...current, ...added].map((asset) => [asset.filename, asset])).values()]); }

  function onDragEnd(event: DragEndEvent) {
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

  function clearProject() {
    Modal.confirm({ title: 'Start a new project?', content: 'This clears the current scene mappings. Imported images remain in your library.', okText: 'Clear project', okButtonProps: { danger: true }, cancelText: 'Keep editing', onOk: () => { setScenes([{ id: newId(), image: '', startPhrase: '' }]); } });
  }

  async function copyJson() {
    try { await navigator.clipboard.writeText(json); messageApi.success('JSON copied to clipboard.'); }
    catch { messageApi.error('Clipboard access is unavailable in this browser.'); }
  }

  return <main className="app-shell">
    {contextHolder}
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><VideoCameraOutlined /></div><div><div className="brand-name">Scene Builder</div><div className="brand-sub">Video Builder · Phase 1</div></div></div>
      <div className="toolbar-actions">
        <Button onClick={clearProject}><FileAddOutlined /> New Project</Button>
        <Button onClick={() => importInput?.click()}>Import JSON</Button>
        <input ref={setImportInput} type="file" accept="application/json,.json" hidden onChange={(event) => { void importJson(event.target.files?.[0]); event.target.value = ''; }} />
        <Button type="primary" icon={<DownloadOutlined />} onClick={exportFile}>Export JSON</Button>
      </div>
    </header>

    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <section className="workspace">
        <aside className="panel">
          <div className="panel-header"><div><div className="panel-title">Image library</div><div className="panel-caption">Drag images into a scene</div></div><span className="asset-count">{assets.length} assets</span></div>
          <div className="library-content"><ImageLibrary assets={assets} onAdded={addAssets} /></div>
        </aside>

        <section className="panel scene-panel">
          <div className="panel-header scene-header"><div><div className="panel-title">Scene editor</div><div className="panel-caption">Arrange visuals and match them to narration</div></div><div className="scene-controls"><span className="asset-count">{scenes.length} scenes</span><Button type="primary" icon={<PlusOutlined />} onClick={() => setScenes((current) => [...current, { id: newId(), image: '', startPhrase: '' }])}>Add scene</Button></div></div>
          <div className="scene-scroll"><SortableContext items={scenes.map((scene) => scene.id)} strategy={verticalListSortingStrategy}><div className="scene-stack">
            {scenes.map((scene, index) => <SceneRow key={scene.id} scene={scene} index={index} asset={assetByFilename.get(scene.image)} onPhrase={(value) => update(scene.id, { startPhrase: value })} onDelete={() => setScenes((current) => current.filter((item) => item.id !== scene.id))} />)}
          </div></SortableContext></div>
          <div className="scene-footer"><span className="footer-note">Scene order determines playback sequence</span><span className="status-line">{scenes.length} mappings</span></div>
        </section>

        <section className="panel json-panel">
          <div className="panel-header json-header"><div><div className="panel-title">JSON preview</div><div className="panel-caption">Your scene mapping updates as you edit</div></div><Button icon={<CopyOutlined />} onClick={() => void copyJson()}>Copy JSON</Button></div>
          <div className="json-content">
            {(missingOnImport.length > 0 || issues.length > 0) && <div className="warning-list">
              {missingOnImport.map((filename) => <span className="warning-chip error" key={filename}>Missing image: {filename}</span>)}
              {issues.filter((issue) => issue.kind !== 'missing').map((issue, index) => <span key={`${issue.kind}-${issue.index}-${index}`} className={`warning-chip ${issue.kind === 'empty' ? 'error' : ''}`}>Scene {issue.index + 1}: {issue.message}</span>)}
              {issues.filter((issue) => issue.kind === 'missing').map((issue) => <span key={`missing-${issue.index}`} className="warning-chip error">Scene {issue.index + 1}: image not assigned</span>)}
            </div>}
            <pre className="json-preview">{json}</pre>
          </div>
        </section>
      </section>
    </DndContext>
  </main>;
}
