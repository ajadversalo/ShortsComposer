import type { SceneMapping } from '@/types/scene';

export function exportMappings(scenes: SceneMapping[]): string {
  return JSON.stringify(scenes.map(({ image, startPhrase, includeCaption }) => ({ image, startPhrase, ...(includeCaption === false ? { includeCaption: false } : {} ) })), null, 2);
}

export function parseMappings(value: unknown): SceneMapping[] {
  if (!Array.isArray(value)) throw new Error('JSON must contain an array of scene mappings.');
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || typeof item.image !== 'string' || typeof item.startPhrase !== 'string') {
      throw new Error(`Scene ${index + 1} must have string "image" and "startPhrase" fields.`);
    }
    return { image: item.image, startPhrase: item.startPhrase, includeCaption: item.includeCaption !== false };
  });
}
