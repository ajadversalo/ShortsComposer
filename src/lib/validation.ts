import type { EditorScene } from '@/types/scene';

export interface SceneIssue { index: number; message: string; kind: 'missing' | 'empty' | 'duplicate' }

export function validateScenes(scenes: EditorScene[], allowEmptyFinalPhrase = false): SceneIssue[] {
  const issues: SceneIssue[] = [];
  const phrases = new Map<string, number[]>();
  scenes.forEach((scene, index) => {
    if (!scene.image) issues.push({ index, message: 'Choose an image or video.', kind: 'missing' });
    if (!scene.startPhrase.trim() && !(allowEmptyFinalPhrase && index === scenes.length - 1)) issues.push({ index, message: 'Add a narration phrase.', kind: 'empty' });
    const phrase = scene.startPhrase.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
    if (phrase) phrases.set(phrase, [...(phrases.get(phrase) ?? []), index]);
  });
  phrases.forEach((indexes) => {
    if (indexes.length > 1) indexes.forEach((index) => issues.push({ index, message: 'This phrase is duplicated.', kind: 'duplicate' }));
  });
  return issues;
}
