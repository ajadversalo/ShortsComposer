'use client';

import { Button, Checkbox, Input, InputNumber } from 'antd';
import { DeleteOutlined, HolderOutlined } from '@ant-design/icons';
import { useDroppable } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { EditorScene, ImageAsset } from '@/types/scene';

export default function SceneRow({ scene, index, asset, onPhrase, onCaptionToggle, onZoomToggle, onZoomDirection, onDuration, onDelete, thumbnailMode, timingMode = 'narration' }: { scene: EditorScene; index: number; asset?: ImageAsset; onPhrase: (value: string) => void; onCaptionToggle: (value: boolean) => void; onZoomToggle: (value: boolean) => void; onZoomDirection: (value: NonNullable<EditorScene['zoomDirection']>) => void; onDuration?: (value: number) => void; onDelete: () => void; thumbnailMode?: 'thumbnails'; timingMode?: 'narration' | 'music' | 'narration-music' }) {
  const isVideo = asset?.mediaType === 'video' || /\.(mp4|webm|mov)$/i.test(asset?.filename ?? scene.image);
  const zoomDirectionOptions = [{ value: 'top-left', label: 'Top-left', symbol: '↖' }, { value: 'top', label: 'Top', symbol: '↑' }, { value: 'top-right', label: 'Top-right', symbol: '↗' }, { value: 'left', label: 'Left', symbol: '←' }, { value: 'center', label: 'Center', symbol: '•' }, { value: 'right', label: 'Right', symbol: '→' }, { value: 'bottom-left', label: 'Bottom-left', symbol: '↙' }, { value: 'bottom', label: 'Bottom', symbol: '↓' }, { value: 'bottom-right', label: 'Bottom-right', symbol: '↘' }];
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: `drop:${scene.id}`, data: { type: 'media-target', sceneId: scene.id } });
  const { attributes, listeners, setNodeRef, transform, transition: sortTransition, isDragging } = useSortable({ id: scene.id, data: { type: 'scene', sceneId: scene.id } });
  if (thumbnailMode) return <article ref={setNodeRef} className={`scene-thumb-card scene-thumb-card-${thumbnailMode} ${isDragging ? 'sorting' : ''}`} style={{ transform: CSS.Transform.toString(transform), transition: sortTransition }} title={scene.startPhrase || 'No start phrase'}>
    <div className="scene-thumb-toolbar"><span>{String(index + 1).padStart(2, '0')}</span><button type="button" className="drag-handle" {...attributes} {...listeners} title="Drag to reorder scene"><HolderOutlined /></button><Button type="text" size="small" aria-label={`Delete scene ${index + 1}`} icon={<DeleteOutlined />} onClick={onDelete} /></div>
    <div ref={setDropRef} className={`scene-thumb-image ${isOver ? 'over' : ''}`} title={scene.startPhrase || 'No start phrase'}>{asset ? (isVideo ? <video src={asset.previewUrl} muted playsInline preload="metadata" /> : <img src={asset.previewUrl} alt={asset.filename} draggable={false} />) : <span>Drop image or video</span>}</div>
    <div className="scene-thumb-name" title={scene.image || 'No image assigned'}>{scene.image || 'No image assigned'}</div>
    <Checkbox checked={scene.zoom === true} onChange={event => onZoomToggle(event.target.checked)}>Subtle zoom</Checkbox>{scene.zoom === true && <div className="zoom-direction-picker" role="group" aria-label={`Scene ${index + 1} zoom direction`}>{zoomDirectionOptions.map(option => <button type="button" key={option.value} className={`zoom-direction-button ${scene.zoomDirection === option.value || (!scene.zoomDirection && option.value === 'center') ? 'selected' : ''}`} onClick={() => onZoomDirection(option.value as NonNullable<EditorScene['zoomDirection']>)} aria-label={option.label} title={option.label}>{option.symbol}</button>)}</div>}{timingMode === 'music' && <label>Duration <InputNumber size="small" min={1} max={120} step={0.5} value={scene.duration ?? 3} onChange={value => { if (value !== null) onDuration?.(value); }} addonAfter="s" aria-label={`Scene ${index + 1} duration in seconds`} /></label>}
  </article>;
  return <div ref={setNodeRef} className={`scene-row ${isDragging ? 'sorting' : ''} ${timingMode === 'music' ? 'music-mode' : ''}`} style={{ transform: CSS.Transform.toString(transform), transition: sortTransition }}>
    <div className="scene-index">{String(index + 1).padStart(2, '0')}</div>
    <div className="drag-handle" {...attributes} {...listeners} title="Reorder scene"><HolderOutlined /></div>
    <div ref={setDropRef} className={`image-zone ${asset ? 'has-image' : ''} ${isOver ? 'over' : ''}`}>
      {asset ? (isVideo ? <video src={asset.previewUrl} muted playsInline loop autoPlay /> : <img src={asset.previewUrl} alt={asset.filename} />) : <span className="image-zone-label">Drop image or video<br />9:16 preview</span>}
      {asset && <span className="image-zone-label">{asset.filename}</span>}
    </div>
    <div className="narration-wrap"><label className="narration-label">Narration phrase</label><Input.TextArea className="narration-input" value={scene.startPhrase} onChange={(event) => onPhrase(event.target.value)} placeholder="Enter the opening phrase for this scene…" /><Checkbox checked={scene.includeCaption !== false} onChange={(event) => onCaptionToggle(event.target.checked)}>Include caption</Checkbox><Checkbox checked={scene.zoom === true} onChange={(event) => onZoomToggle(event.target.checked)}>Subtle zoom (100% → 110%)</Checkbox>{scene.zoom === true && <div className="zoom-direction-picker" role="group" aria-label={`Scene ${index + 1} zoom direction`}>{zoomDirectionOptions.map(option => <button type="button" key={option.value} className={`zoom-direction-button ${scene.zoomDirection === option.value || (!scene.zoomDirection && option.value === 'center') ? 'selected' : ''}`} onClick={() => onZoomDirection(option.value as NonNullable<EditorScene['zoomDirection']>)} aria-label={option.label} title={option.label}>{option.symbol}</button>)}</div>}</div>
    <Button className="delete-button" type="text" aria-label={`Delete scene ${index + 1}`} icon={<DeleteOutlined />} onClick={onDelete} />
    {timingMode === 'music' && <label>Duration <InputNumber min={1} max={120} step={0.5} value={scene.duration ?? 3} onChange={value => { if (value !== null) onDuration?.(value); }} addonAfter="s" aria-label={`Scene ${index + 1} duration in seconds`} /></label>}
  </div>;
}
