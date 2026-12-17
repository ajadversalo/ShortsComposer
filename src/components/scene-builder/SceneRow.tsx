'use client';

import { Button, Checkbox, Collapse, Input, InputNumber, Select } from 'antd';
import { DeleteOutlined, HolderOutlined } from '@ant-design/icons';
import { useDroppable } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { EditorScene, ImageAsset, SceneMotion, SceneTransitionType } from '@/types/scene';

const defaultMotion: SceneMotion = { type: 'none', startScale: 1, endScale: 1.4, focusX: 0.5, focusY: 0.5 };

export default function SceneRow({ scene, index, asset, defaultTransition, onPhrase, onCaptionToggle, onMotion, onFocus, onTransition, onDelete, thumbnailMode }: { scene: EditorScene; index: number; asset?: ImageAsset; defaultTransition: SceneTransitionType; onPhrase: (value: string) => void; onCaptionToggle: (value: boolean) => void; onMotion: (value: SceneMotion) => void; onFocus: (x: number, y: number) => void; onTransition: (type: SceneTransitionType, duration: number) => void; onDelete: () => void; thumbnailMode?: 'thumbnails' }) {
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: `drop:${scene.id}`, data: { type: 'image-target', sceneId: scene.id } });
  const { attributes, listeners, setNodeRef, transform, transition: sortTransition, isDragging } = useSortable({ id: scene.id, data: { type: 'scene', sceneId: scene.id } });
  if (thumbnailMode) return <article ref={setNodeRef} className={`scene-thumb-card scene-thumb-card-${thumbnailMode} ${isDragging ? 'sorting' : ''}`} style={{ transform: CSS.Transform.toString(transform), transition: sortTransition }} title={scene.startPhrase || 'No start phrase'}>
    <div className="scene-thumb-toolbar"><span>{String(index + 1).padStart(2, '0')}</span><button type="button" className="drag-handle" {...attributes} {...listeners} title="Drag to reorder scene"><HolderOutlined /></button><Button type="text" size="small" aria-label={`Delete scene ${index + 1}`} icon={<DeleteOutlined />} onClick={onDelete} /></div>
    <div ref={setDropRef} className={`scene-thumb-image ${isOver ? 'over' : ''}`} title={scene.startPhrase || 'No start phrase'}>{asset ? <img src={asset.previewUrl} alt={asset.filename} draggable={false} /> : <span>Drop image</span>}</div>
    <div className="scene-thumb-name" title={scene.image || 'No image assigned'}>{scene.image || 'No image assigned'}</div>
  </article>;
  const motion = scene.motion ?? defaultMotion;
  const sceneTransition: SceneTransitionType = scene.transition ?? defaultTransition;
  const setFocusFromClick = (event: React.MouseEvent<HTMLDivElement>) => { if (!asset) return; const rect = event.currentTarget.getBoundingClientRect(); onFocus((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height); };
  const motionControls = <div className="motion-controls"><div className="motion-control-row"><label>Effect<Select size="small" value={motion.type} onChange={type => onMotion({ ...motion, type })} options={[{ value: 'none', label: 'None' }, { value: 'zoom-in', label: 'Zoom in' }, { value: 'zoom-out', label: 'Zoom out' }]} /></label><label>Start<InputNumber size="small" min={1} max={3} step={0.1} value={motion.startScale} onChange={value => onMotion({ ...motion, startScale: Number(value ?? 1) })} addonAfter="×" /></label><label>End<InputNumber size="small" min={1} max={3} step={0.1} value={motion.endScale} onChange={value => onMotion({ ...motion, endScale: Number(value ?? 1.4) })} addonAfter="×" /></label></div><div className="motion-focus-help">Click the preview to choose the focus area · {Math.round(motion.focusX * 100)}% / {Math.round(motion.focusY * 100)}%</div></div>;
  const transitionControls = <div className="motion-controls"><div className="motion-control-row"><label>Style<Select size="small" value={sceneTransition} onChange={type => onTransition(type as SceneTransitionType, scene.transitionDuration ?? 0.8)} options={[{ value: 'cut', label: 'Cut' }, { value: 'crossfade', label: 'Crossfade' }, { value: 'dissolve', label: 'Dissolve' }, { value: 'wipeleft', label: 'Wipe left' }, { value: 'wiperight', label: 'Wipe right' }, { value: 'slideleft', label: 'Slide left' }, { value: 'slideright', label: 'Slide right' }, { value: 'circleopen', label: 'Circle reveal' }]} /></label><label>Duration<InputNumber size="small" min={0} max={2} step={0.1} value={scene.transitionDuration ?? 0.8} onChange={value => onTransition(sceneTransition, Number(value ?? 0.8))} addonAfter="s" /></label></div><div className="motion-focus-help">Transition applied when entering scene {String(index + 1).padStart(2, '0')}</div></div>;
  return <div ref={setNodeRef} className={`scene-row ${isDragging ? 'sorting' : ''}`} style={{ transform: CSS.Transform.toString(transform), transition: sortTransition }}>
    <div className="scene-index">{String(index + 1).padStart(2, '0')}</div>
    <div className="drag-handle" {...attributes} {...listeners} title="Reorder scene"><HolderOutlined /></div>
    <div ref={setDropRef} onClick={setFocusFromClick} className={`image-zone ${asset ? 'has-image' : ''} ${isOver ? 'over' : ''}`}>
      {asset ? <><img src={asset.previewUrl} alt={asset.filename} style={{ transform: `scale(${motion.type === 'none' ? 1 : motion.endScale})`, transformOrigin: `${motion.focusX * 100}% ${motion.focusY * 100}%` }} /><span className="image-focus-point" style={{ left: `${motion.focusX * 100}%`, top: `${motion.focusY * 100}%` }} /></> : <span className="image-zone-label">Drop image<br />9:16 preview</span>}
      {asset && <span className="image-zone-label">{asset.filename}</span>}
    </div>
    <div className="narration-wrap"><label className="narration-label">Narration phrase</label><Input.TextArea className="narration-input" value={scene.startPhrase} onChange={(event) => onPhrase(event.target.value)} placeholder="Enter the opening phrase for this scene…" /><Checkbox checked={scene.includeCaption !== false} onChange={(event) => onCaptionToggle(event.target.checked)}>Include caption</Checkbox><Collapse className="motion-collapse" ghost items={[{ key: 'motion', label: 'Motion', children: motionControls }, { key: 'transition', label: 'Transition', children: transitionControls }]} /></div>
    <Button className="delete-button" type="text" aria-label={`Delete scene ${index + 1}`} icon={<DeleteOutlined />} onClick={onDelete} />
  </div>;
}
