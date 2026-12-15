export interface SceneMapping {
  image: string;
  startPhrase: string;
}

export interface EditorScene extends SceneMapping {
  id: string;
}

export interface ImageAsset {
  id: string;
  filename: string;
  previewUrl: string;
}
