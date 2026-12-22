import type { SceneMapping } from '@/types/scene';

export function exportMappings(scenes: SceneMapping[]): string {
  return JSON.stringify(scenes.map(({ image, startPhrase, includeCaption, duration }) => ({ image, startPhrase, ...(includeCaption === false ? { includeCaption: false } : {}), ...(duration !== undefined && duration !== 3 ? { duration } : {}) })), null, 2);
}

export function parseMappings(value: unknown): SceneMapping[] {
  if (!Array.isArray(value)) throw new Error('JSON must contain an array of scene mappings.');
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || typeof item.image !== 'string' || typeof item.startPhrase !== 'string') {
      throw new Error(`Scene ${index + 1} must have string "image" and "startPhrase" fields.`);
    }
    if ('duration' in item && (typeof item.duration !== 'number' || !Number.isFinite(item.duration) || item.duration < 1 || item.duration > 120)) throw new Error(`Scene ${index + 1} duration must be between 1 and 120 seconds.`);
    return { image: item.image, startPhrase: item.startPhrase, includeCaption: item.includeCaption !== false, ...(typeof item.duration === 'number' ? { duration: item.duration } : {}) };
  });
}
