export interface SceneMapping {
  image: string;
  startPhrase: string;
  includeCaption?: boolean;
  motion?: SceneMotion;
  transition?: SceneTransitionType;
  transitionDuration?: number;
}

export type SceneMotionType = 'none' | 'zoom-in' | 'zoom-out';

export interface SceneMotion {
  type: SceneMotionType;
  startScale: number;
  endScale: number;
  focusX: number;
  focusY: number;
}

export type SceneTransitionType = 'cut' | 'crossfade' | 'dissolve' | 'wipeleft' | 'wiperight' | 'slideleft' | 'slideright' | 'circleopen';

export interface EditorScene extends SceneMapping {
  id: string;
}

export interface ImageAsset {
  id: string;
  filename: string;
  previewUrl: string;
}
