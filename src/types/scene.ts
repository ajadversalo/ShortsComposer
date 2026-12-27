export interface SceneMapping {
  /** The imported image or video filename. Kept as `image` for JSON compatibility. */
  image: string;
  startPhrase: string;
  includeCaption?: boolean;
  zoom?: boolean;
  zoomDirection?: 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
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
