import type { SceneMapping, SceneMotion } from '@/types/scene';

function normalizeMotion(value: unknown): SceneMotion {
  if (!value || typeof value !== 'object') return { type: 'none', startScale: 1, endScale: 1.4, focusX: 0.5, focusY: 0.5 };
  const item = value as Partial<SceneMotion>;
  return {
    type: item.type === 'zoom-in' || item.type === 'zoom-out' ? item.type : 'none',
    startScale: Math.min(3, Math.max(1, Number(item.startScale) || 1)),
    endScale: Math.min(3, Math.max(1, Number(item.endScale) || 1.4)),
    focusX: Math.min(1, Math.max(0, Number(item.focusX) || 0.5)),
    focusY: Math.min(1, Math.max(0, Number(item.focusY) || 0.5)),
  };
}

export function exportMappings(scenes: SceneMapping[]): string {
  return JSON.stringify(scenes.map(({ image, startPhrase, includeCaption, motion, transition, transitionDuration }) => ({ image, startPhrase, ...(includeCaption === false ? { includeCaption: false } : {}), ...(motion && motion.type !== 'none' ? { motion } : {}), ...(transition ? { transition, transitionDuration: transitionDuration ?? 0.5 } : {}) })), null, 2);
}

export function parseMappings(value: unknown): SceneMapping[] {
  if (!Array.isArray(value)) throw new Error('JSON must contain an array of scene mappings.');
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || typeof item.image !== 'string' || typeof item.startPhrase !== 'string') {
      throw new Error(`Scene ${index + 1} must have string "image" and "startPhrase" fields.`);
    }
    const transition = item.transition === 'cut' || item.transition === 'crossfade' || item.transition === 'dissolve' || item.transition === 'wipeleft' || item.transition === 'wiperight' || item.transition === 'slideleft' || item.transition === 'slideright' || item.transition === 'circleopen' ? item.transition : undefined;
    return { image: item.image, startPhrase: item.startPhrase, includeCaption: item.includeCaption !== false, motion: normalizeMotion(item.motion), transition, transitionDuration: transition ? Math.min(2, Math.max(0, Number(item.transitionDuration) || 0.5)) : undefined };
  });
}
