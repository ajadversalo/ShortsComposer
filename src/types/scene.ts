export interface SceneMapping {
  /** The imported image or video filename. Kept as `image` for JSON compatibility. */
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
  mediaType?: 'image' | 'video';
}
