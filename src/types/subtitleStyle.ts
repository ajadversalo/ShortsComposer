export type SubtitleStyle = {
  position: 'top' | 'middle' | 'bottom' | 'custom';
  positionY: number;
  font: string;
  size: number;
  color: string;
  outlineColor: string;
  outlineWidth: number;
  shadow: number;
  bold: boolean;
  glassBackground: boolean;
  glassOpacity: number;
  glassBorder: boolean;
  blackBackground: boolean;
  wordHighlight?: boolean;
  wordOnly?: boolean;
};

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  position: 'custom',
  positionY: 74,
  font: 'Arial',
  size: 14,
  color: '#FFFFFF',
  outlineColor: '#000000',
  outlineWidth: 1,
  shadow: 0,
  bold: true,
  glassBackground: true,
  glassOpacity: 0.52,
  glassBorder: true,
  blackBackground: false,
  wordHighlight: false,
  wordOnly: false,
};

export function isSubtitleStyle(value: unknown): value is SubtitleStyle {
  if (!value || typeof value !== 'object') return false;
  const style = value as Record<string, unknown>;
  return (style.position === 'top' || style.position === 'middle' || style.position === 'bottom' || style.position === 'custom')
    && typeof style.positionY === 'number' && Number.isFinite(style.positionY) && style.positionY >= 0 && style.positionY <= 100
    && typeof style.font === 'string' && style.font.length > 0 && style.font.length <= 60
    && typeof style.size === 'number' && Number.isFinite(style.size) && style.size >= 8 && style.size <= 96
    && typeof style.color === 'string' && /^#[0-9a-f]{6}$/i.test(style.color)
    && typeof style.outlineColor === 'string' && /^#[0-9a-f]{6}$/i.test(style.outlineColor)
    && typeof style.outlineWidth === 'number' && Number.isFinite(style.outlineWidth) && style.outlineWidth >= 0 && style.outlineWidth <= 8
    && typeof style.shadow === 'number' && Number.isFinite(style.shadow) && style.shadow >= 0 && style.shadow <= 8
    && typeof style.bold === 'boolean'
    && typeof style.glassBackground === 'boolean'
    && typeof style.glassOpacity === 'number' && Number.isFinite(style.glassOpacity) && style.glassOpacity >= 0.1 && style.glassOpacity <= 0.95
    && typeof style.glassBorder === 'boolean'
    && typeof style.blackBackground === 'boolean'
    && (style.wordHighlight === undefined || typeof style.wordHighlight === 'boolean')
    && (style.wordOnly === undefined || typeof style.wordOnly === 'boolean');
}
