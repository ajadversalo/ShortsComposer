export interface SceneMapping {
  image: string;
  startPhrase: string;
  includeCaption?: boolean;
  zoom?: boolean;
  duration?: number;
}

export interface EditorScene extends SceneMapping {
  id: string;
}

export interface ImageAsset {
  id: string;
  filename: string;
  previewUrl: string;
}
