'use client';

import { useRef, useState } from 'react';
import { Button, message, Popconfirm } from 'antd';
import { DeleteOutlined, UploadOutlined } from '@ant-design/icons';
import { useDraggable } from '@dnd-kit/core';
import type { ImageAsset } from '@/types/scene';

function Thumbnail({ asset, onDelete }: { asset: ImageAsset; onDelete: (asset: ImageAsset) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `image:${asset.filename}`, data: { type: 'image', filename: asset.filename } });
  return <div ref={setNodeRef} {...listeners} {...attributes} className="asset-card" style={{ opacity: isDragging ? .45 : 1, transform: transform ? `translate3d(${transform.x}px,${transform.y}px,0)` : undefined }} title="Drag into a scene">
    <img className="asset-image" src={asset.previewUrl} alt={asset.filename} draggable={false} />
    <div className="asset-filename">{asset.filename}</div>
    <Popconfirm title="Delete this image?" description="This removes the file from this project." okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => onDelete(asset)}><Button className="asset-delete" type="text" danger size="small" aria-label={`Delete ${asset.filename}`} icon={<DeleteOutlined />} onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()} /></Popconfirm>
  </div>;
}

export default function ImageLibrary({ assets, onAdded, onDelete, projectId }: { assets: ImageAsset[]; onAdded: (assets: ImageAsset[]) => void; onDelete: (asset: ImageAsset) => void; projectId: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();

  async function importFiles(files: FileList | File[]) {
    const valid = Array.from(files).filter((file) => /\.(png|jpe?g|webp)$/i.test(file.name));
    if (!valid.length) { messageApi.warning('Choose PNG, JPEG or WebP images.'); return; }
    setBusy(true);
    try {
      const added = await Promise.all(valid.map(async (file) => {
        const body = new FormData(); body.append('file', file); body.append('projectId', projectId);
        const response = await fetch('/api/images', { method: 'POST', body });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? 'Image import failed.');
        return { id: result.filename, filename: result.filename, previewUrl: result.previewUrl } as ImageAsset;
      }));
      onAdded(added);
      messageApi.success(`${added.length} image${added.length === 1 ? '' : 's'} imported.`);
    } catch (error) { messageApi.error(error instanceof Error ? error.message : 'Image import failed.'); }
    finally { setBusy(false); }
  }

  return <>
    {contextHolder}
    <div className={`drop-import ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); void importFiles(event.dataTransfer.files); }}>
      <div className="drop-icon">▧</div>
      <div className="drop-title">Drop images here</div>
      <div className="drop-help">PNG, JPG or WebP · Or browse your files</div>
      <Button type="default" size="small" icon={<UploadOutlined />} loading={busy} onClick={() => inputRef.current?.click()} style={{ marginTop: 13 }}>Import images</Button>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(event) => { if (event.target.files) void importFiles(event.target.files); event.target.value = ''; }} />
    </div>
    {assets.length ? <div className="asset-grid">{assets.map((asset) => <Thumbnail key={asset.filename} asset={asset} onDelete={onDelete} />)}</div> : <div className="empty-library">Your imported images will appear here.</div>}
  </>;
}
