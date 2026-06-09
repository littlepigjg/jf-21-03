export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion';

export const BLEND_MODES: { mode: BlendMode; label: string }[] = [
  { mode: 'normal', label: '正常' },
  { mode: 'multiply', label: '正片叠底' },
  { mode: 'screen', label: '滤色' },
  { mode: 'overlay', label: '叠加' },
  { mode: 'darken', label: '变暗' },
  { mode: 'lighten', label: '变亮' },
  { mode: 'color-dodge', label: '颜色减淡' },
  { mode: 'color-burn', label: '颜色加深' },
  { mode: 'hard-light', label: '强光' },
  { mode: 'soft-light', label: '柔光' },
  { mode: 'difference', label: '差值' },
  { mode: 'exclusion', label: '排除' },
];

export interface Layer {
  id: string;
  name: string;
  imageData: ImageData;
  opacity: number;
  blendMode: BlendMode;
  visible: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Frame {
  id: string;
  imageData: ImageData;
  delay: number;
  width: number;
  height: number;
  disposalMethod: number;
  layers: Layer[];
}

export interface Caption {
  id: string;
  text: string;
  frameRange: [number, number];
  x: number;
  y: number;
  fontSize: number;
  fontFamily: string;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  align: 'left' | 'center' | 'right';
}

export interface CropConfig {
  enabled: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExportConfig {
  colors: number;
  quality: number;
  fps: number;
  dither: boolean;
  repeat: number;
  width: number;
  height: number;
}

export interface EditorState {
  frames: Frame[];
  selectedFrameIndex: number;
  captions: Caption[];
  crop: CropConfig;
  exportConfig: ExportConfig;
  isPlaying: boolean;
  playbackSpeed: number;
  currentFrameIndex: number;
  canvasWidth: number;
  canvasHeight: number;
}
