'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, message, Popconfirm } from 'antd';
import { AppstoreOutlined, DeleteOutlined, PictureOutlined, UnorderedListOutlined, UploadOutlined } from '@ant-design/icons';
import { useDraggable } from '@dnd-kit/core';
import type { ImageAsset } from '@/types/scene';

type LibraryView = 'thumbnails' | 'grid' | 'list' | 'icons';

const viewOptions: { key: LibraryView; label: string; icon: React.ReactNode }[] = [
  { key: 'thumbnails', label: 'Thumbnails', icon: <PictureOutlined /> },
  { key: 'grid', label: 'Grid', icon: <AppstoreOutlined /> },
  { key: 'list', label: 'List', icon: <UnorderedListOutlined /> },
  { key: 'icons', label: 'Icons', icon: <span className="asset-view-icon-glyph">▦</span> },
];

function AssetCard({ asset, onDelete, view }: { asset: ImageAsset; onDelete: (asset: ImageAsset) => void; view: LibraryView }) {
  const isVideo = asset.mediaType === 'video' || /\.(mp4|webm|mov)$/i.test(asset.filename);
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `media:${asset.filename}`, data: { type: 'media', filename: asset.filename } });
  return <div ref={setNodeRef} {...listeners} {...attributes} className={`asset-card asset-card-${view}`} style={{ opacity: isDragging ? .45 : 1, transform: transform ? `translate3d(${transform.x}px,${transform.y}px,0)` : undefined }} title="Drag into a scene">
    {isVideo ? <video className="asset-image" src={asset.previewUrl} muted playsInline preload="metadata" /> : <img className="asset-image" src={asset.previewUrl} alt={asset.filename} draggable={false} />}
    <div className="asset-filename" title={asset.filename}>{asset.filename}</div>
    <Popconfirm title={`Delete this ${isVideo ? 'video' : 'image'}?`} description="This removes the file from this project." okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => onDelete(asset)}><Button className="asset-delete" type="text" danger size="small" aria-label={`Delete ${asset.filename}`} icon={<DeleteOutlined />} onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()} /></Popconfirm>
  </div>;
}

export default function ImageLibrary({ assets, onAdded, onDelete, projectId, hideImport = false }: { assets: ImageAsset[]; onAdded: (assets: ImageAsset[], projectId: string) => void; onDelete: (asset: ImageAsset) => void; projectId: string; hideImport?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<LibraryView>('icons');
  const [hiddenFilenames, setHiddenFilenames] = useState<Set<string>>(() => new Set());
  const [messageApi, contextHolder] = message.useMessage();
  const visibleAssets = assets.filter(asset => !hiddenFilenames.has(asset.filename));

  useEffect(() => {
    setHiddenFilenames(new Set());
    const saved = window.localStorage.getItem(`shorts-composer:image-view:${projectId}`) as LibraryView | null;
    if (saved && viewOptions.some(option => option.key === saved)) setView(saved);
  }, [projectId]);

  function changeView(nextView: LibraryView) {
    setView(nextView);
    window.localStorage.setItem(`shorts-composer:image-view:${projectId}`, nextView);
  }

  async function importFiles(files: FileList | File[]) {
    const valid = Array.from(files).filter((file) => /\.(png|jpe?g|webp|mp4|webm|mov)$/i.test(file.name));
    if (!valid.length) { messageApi.warning('Choose PNG, JPEG, WebP, MP4, WebM or MOV files.'); return; }
    setBusy(true);
    try {
      const added = await Promise.all(valid.map(async (file) => {
        const body = new FormData(); body.append('file', file); body.append('projectId', projectId);
        const response = await fetch('/api/images', { method: 'POST', body });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? 'Media import failed.');
        return { id: result.filename, filename: result.filename, previewUrl: result.previewUrl, mediaType: /\.(mp4|webm|mov)$/i.test(result.filename) ? 'video' : 'image' } as ImageAsset;
      }));
      setHiddenFilenames(current => {
        const next = new Set(current);
        added.forEach(asset => next.delete(asset.filename));
        return next;
      });
      onAdded(added, projectId);
      messageApi.success(`${added.length} image${added.length === 1 ? '' : 's'} imported.`);
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Image import failed.'); }
    finally { setBusy(false); }
  }

  return <>
    {contextHolder}
    <div className="asset-library-toolbar">
      <span className="asset-library-label">View</span>
      <div className="asset-view-switcher" role="group" aria-label="Image library view">
        {viewOptions.map(option => <button key={option.key} type="button" className={`asset-view-button ${view === option.key ? 'active' : ''}`} aria-label={option.label} aria-pressed={view === option.key} title={option.label} onClick={() => changeView(option.key)}>{option.icon}<span>{option.label}</span></button>)}
      </div>
      {hiddenFilenames.size > 0 ? <Button size="small" onClick={() => setHiddenFilenames(new Set())}>Show all images</Button> : <Button size="small" title="Hide images from this list only; no files are deleted" disabled={!assets.length} onClick={() => setHiddenFilenames(new Set(assets.map(asset => asset.filename)))}>Clear images</Button>}
    </div>
    {!hideImport && <div className={`drop-import ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); void importFiles(event.dataTransfer.files); }}>
      <div className="drop-icon">▧</div>
      <div className="drop-title">Drop images here</div>
      <div className="drop-help">PNG, JPG or WebP · Or browse your files</div>
      <Button type="default" size="small" icon={<UploadOutlined />} loading={busy} onClick={() => inputRef.current?.click()} style={{ marginTop: 13 }}>Import images</Button>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(event) => { if (event.target.files) void importFiles(event.target.files); event.target.value = ''; }} />
    </div>}
    <div className="asset-library-scroll">
      {visibleAssets.length ? <div className={`asset-grid asset-grid-${view}`}>{visibleAssets.map((asset) => <AssetCard key={asset.filename} asset={asset} onDelete={onDelete} view={view} />)}</div> : <div className="empty-library">{hiddenFilenames.size ? 'Images hidden from this list only. No files were deleted.' : 'Your imported images will appear here.'}</div>}
    </div>
  </>;
}
