'use client';

import { Button, Checkbox, Input } from 'antd';
import { DeleteOutlined, HolderOutlined } from '@ant-design/icons';
import { useDroppable } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { EditorScene, ImageAsset } from '@/types/scene';

export default function SceneRow({ scene, index, asset, onPhrase, onCaptionToggle, onDelete }: { scene: EditorScene; index: number; asset?: ImageAsset; onPhrase: (value: string) => void; onCaptionToggle: (value: boolean) => void; onDelete: () => void }) {
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: `drop:${scene.id}`, data: { type: 'image-target', sceneId: scene.id } });
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: scene.id, data: { type: 'scene', sceneId: scene.id } });
  return <div ref={setNodeRef} className={`scene-row ${isDragging ? 'sorting' : ''}`} style={{ transform: CSS.Transform.toString(transform), transition }}>
    <div className="scene-index">{String(index + 1).padStart(2, '0')}</div>
    <div className="drag-handle" {...attributes} {...listeners} title="Reorder scene"><HolderOutlined /></div>
    <div ref={setDropRef} className={`image-zone ${asset ? 'has-image' : ''} ${isOver ? 'over' : ''}`}>
      {asset ? <img src={asset.previewUrl} alt={asset.filename} /> : <span className="image-zone-label">Drop image<br />9:16 preview</span>}
      {asset && <span className="image-zone-label">{asset.filename}</span>}
    </div>
    <div className="narration-wrap"><label className="narration-label">Narration phrase</label><Input.TextArea className="narration-input" value={scene.startPhrase} onChange={(event) => onPhrase(event.target.value)} placeholder="Enter the opening phrase for this scene…" /><Checkbox checked={scene.includeCaption !== false} onChange={(event) => onCaptionToggle(event.target.checked)}>Include caption</Checkbox></div>
    <Button className="delete-button" type="text" aria-label={`Delete scene ${index + 1}`} icon={<DeleteOutlined />} onClick={onDelete} />
  </div>;
}
