import { create } from 'zustand';
import type { Frame, Caption, CropConfig, ExportConfig, Layer, BlendMode } from '@/types';
import { generateId, cloneImageData, createBlankImageData } from '@/utils/imageUtils';
import { globalBlendEngine } from '@/utils/layerBlendEngine';

interface EditorStore {
  frames: Frame[];
  selectedFrameIndex: number;
  selectedLayerId: string | null;
  captions: Caption[];
  crop: CropConfig;
  exportConfig: ExportConfig;
  isPlaying: boolean;
  playbackSpeed: number;
  currentFrameIndex: number;
  canvasWidth: number;
  canvasHeight: number;
  showImportDialog: boolean;
  showExportDialog: boolean;

  setFrames: (frames: Frame[]) => void;
  setSelectedFrameIndex: (index: number) => void;
  setSelectedLayerId: (id: string | null) => void;
  setCurrentFrameIndex: (index: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;
  setShowImportDialog: (show: boolean) => void;
  setShowExportDialog: (show: boolean) => void;

  addFrame: (imageData?: ImageData, afterIndex?: number) => void;
  deleteFrame: (index: number) => void;
  duplicateFrame: (index: number) => void;
  moveFrame: (fromIndex: number, toIndex: number) => void;
  setFrameDelay: (index: number, delay: number) => void;
  setAllFrameDelays: (delay: number) => void;

  addLayer: (frameIndex: number, imageData?: ImageData, name?: string) => void;
  deleteLayer: (frameIndex: number, layerId: string) => void;
  duplicateLayer: (frameIndex: number, layerId: string) => void;
  moveLayer: (frameIndex: number, fromIndex: number, toIndex: number) => void;
  updateLayer: (frameIndex: number, layerId: string, updates: Partial<Layer>) => void;
  setLayerOpacity: (frameIndex: number, layerId: string, opacity: number) => void;
  setLayerBlendMode: (frameIndex: number, layerId: string, blendMode: BlendMode) => void;
  setLayerVisible: (frameIndex: number, layerId: string, visible: boolean) => void;

  addCaption: (caption?: Partial<Caption>) => void;
  updateCaption: (id: string, updates: Partial<Caption>) => void;
  deleteCaption: (id: string) => void;

  setCrop: (crop: Partial<CropConfig>) => void;
  setExportConfig: (config: Partial<ExportConfig>) => void;

  clearAll: () => void;
}

const defaultCrop: CropConfig = {
  enabled: false,
  x: 0,
  y: 0,
  width: 0,
  height: 0,
};

const defaultExportConfig: ExportConfig = {
  colors: 256,
  quality: 80,
  fps: 15,
  dither: true,
  repeat: 0,
  width: 0,
  height: 0,
};

function createDefaultLayer(width: number, height: number, imageData?: ImageData, name?: string): Layer {
  return {
    id: generateId(),
    name: name || '图层 1',
    imageData: imageData ? cloneImageData(imageData) : createBlankImageData(width, height),
    opacity: 1,
    blendMode: 'normal',
    visible: true,
    x: 0,
    y: 0,
    width,
    height,
  };
}

function ensureFrameLayers(frame: Frame): Frame {
  if (frame.layers && frame.layers.length > 0) return frame;
  return {
    ...frame,
    layers: [createDefaultLayer(frame.width, frame.height, frame.imageData, '背景')],
  };
}

export const useEditorStore = create<EditorStore>((set, get) => ({
  frames: [],
  selectedFrameIndex: -1,
  selectedLayerId: null,
  captions: [],
  crop: defaultCrop,
  exportConfig: defaultExportConfig,
  isPlaying: false,
  playbackSpeed: 1,
  currentFrameIndex: 0,
  canvasWidth: 640,
  canvasHeight: 480,
  showImportDialog: false,
  showExportDialog: false,

  setFrames: (frames) => {
    if (frames.length > 0) {
      const processedFrames = frames.map(ensureFrameLayers);
      const firstFrame = processedFrames[0];
      const exportCfg = get().exportConfig;
      globalBlendEngine.markAllDirty();
      set({
        frames: processedFrames,
        selectedFrameIndex: 0,
        selectedLayerId: firstFrame.layers[0]?.id || null,
        currentFrameIndex: 0,
        canvasWidth: firstFrame.width,
        canvasHeight: firstFrame.height,
        crop: {
          ...get().crop,
          width: firstFrame.width,
          height: firstFrame.height,
        },
        exportConfig: {
          ...exportCfg,
          width: exportCfg.width || firstFrame.width,
          height: exportCfg.height || firstFrame.height,
        },
      });
    } else {
      set({ frames, selectedFrameIndex: -1, selectedLayerId: null, currentFrameIndex: 0 });
    }
  },

  setSelectedFrameIndex: (index) => {
    const state = get();
    const frame = state.frames[index];
    set({
      selectedFrameIndex: index,
      selectedLayerId: frame?.layers?.[0]?.id || null,
    });
  },
  setSelectedLayerId: (id) => set({ selectedLayerId: id }),
  setCurrentFrameIndex: (index) => set({ currentFrameIndex: index }),
  setIsPlaying: (playing) => set({ isPlaying: playing }),
  setPlaybackSpeed: (speed) => set({ playbackSpeed: speed }),
  setShowImportDialog: (show) => set({ showImportDialog: show }),
  setShowExportDialog: (show) => set({ showExportDialog: show }),

  addFrame: (imageData, afterIndex) => {
    const state = get();
    const width = state.canvasWidth;
    const height = state.canvasHeight;
    const baseImageData = imageData || createBlankImageData(width, height);
    const newFrame: Frame = {
      id: generateId(),
      imageData: baseImageData,
      delay: 100,
      width,
      height,
      disposalMethod: 2,
      layers: [createDefaultLayer(width, height, baseImageData, '背景')],
    };

    globalBlendEngine.markAllDirty();
    const newFrames = [...state.frames];
    if (afterIndex !== undefined && afterIndex >= 0 && afterIndex < newFrames.length) {
      newFrames.splice(afterIndex + 1, 0, newFrame);
      set({ frames: newFrames, selectedFrameIndex: afterIndex + 1, selectedLayerId: newFrame.layers[0].id });
    } else {
      newFrames.push(newFrame);
      set({ frames: newFrames, selectedFrameIndex: newFrames.length - 1, selectedLayerId: newFrame.layers[0].id });
    }
  },

  deleteFrame: (index) => {
    const state = get();
    if (state.frames.length <= 1) {
      globalBlendEngine.markAllDirty();
      set({ frames: [], selectedFrameIndex: -1, selectedLayerId: null, currentFrameIndex: 0 });
      return;
    }
    const newFrames = state.frames.filter((_, i) => i !== index);
    const newSelected = index >= newFrames.length ? newFrames.length - 1 : index;
    globalBlendEngine.markAllDirty();
    set({
      frames: newFrames,
      selectedFrameIndex: newSelected,
      selectedLayerId: newFrames[newSelected]?.layers[0]?.id || null,
      currentFrameIndex: Math.min(state.currentFrameIndex, newFrames.length - 1),
    });
  },

  duplicateFrame: (index) => {
    const state = get();
    const frame = state.frames[index];
    if (!frame) return;

    const newFrame: Frame = {
      ...frame,
      id: generateId(),
      imageData: cloneImageData(frame.imageData),
      layers: frame.layers.map((l) => ({
        ...l,
        id: generateId(),
        imageData: cloneImageData(l.imageData),
      })),
    };

    globalBlendEngine.markAllDirty();
    const newFrames = [...state.frames];
    newFrames.splice(index + 1, 0, newFrame);
    set({ frames: newFrames, selectedFrameIndex: index + 1, selectedLayerId: newFrame.layers[0]?.id || null });
  },

  moveFrame: (fromIndex, toIndex) => {
    const state = get();
    if (fromIndex === toIndex) return;
    const newFrames = [...state.frames];
    const [removed] = newFrames.splice(fromIndex, 1);
    newFrames.splice(toIndex, 0, removed);
    set({ frames: newFrames, selectedFrameIndex: toIndex });
  },

  setFrameDelay: (index, delay) => {
    const state = get();
    const newFrames = [...state.frames];
    if (newFrames[index]) {
      newFrames[index] = { ...newFrames[index], delay: Math.max(10, delay) };
      set({ frames: newFrames });
    }
  },

  setAllFrameDelays: (delay) => {
    const state = get();
    const newFrames = state.frames.map((f) => ({ ...f, delay: Math.max(10, delay) }));
    set({ frames: newFrames });
  },

  addLayer: (frameIndex, imageData, name) => {
    const state = get();
    const frame = state.frames[frameIndex];
    if (!frame) return;

    const layerName = name || `图层 ${frame.layers.length + 1}`;
    const newLayer = createDefaultLayer(frame.width, frame.height, imageData, layerName);

    const newFrames = [...state.frames];
    newFrames[frameIndex] = {
      ...frame,
      layers: [...frame.layers, newLayer],
    };

    globalBlendEngine.markAllDirty();
    set({ frames: newFrames, selectedLayerId: newLayer.id });
  },

  deleteLayer: (frameIndex, layerId) => {
    const state = get();
    const frame = state.frames[frameIndex];
    if (!frame || frame.layers.length <= 1) return;

    const newLayers = frame.layers.filter((l) => l.id !== layerId);
    const newFrames = [...state.frames];
    newFrames[frameIndex] = { ...frame, layers: newLayers };

    globalBlendEngine.markAllDirty();
    const newSelectedId = state.selectedLayerId === layerId
      ? newLayers[newLayers.length - 1]?.id || null
      : state.selectedLayerId;
    set({ frames: newFrames, selectedLayerId: newSelectedId });
  },

  duplicateLayer: (frameIndex, layerId) => {
    const state = get();
    const frame = state.frames[frameIndex];
    if (!frame) return;

    const layer = frame.layers.find((l) => l.id === layerId);
    if (!layer) return;

    const newLayer: Layer = {
      ...layer,
      id: generateId(),
      name: `${layer.name} 副本`,
      imageData: cloneImageData(layer.imageData),
    };

    const layerIndex = frame.layers.findIndex((l) => l.id === layerId);
    const newLayers = [...frame.layers];
    newLayers.splice(layerIndex + 1, 0, newLayer);

    const newFrames = [...state.frames];
    newFrames[frameIndex] = { ...frame, layers: newLayers };

    globalBlendEngine.markAllDirty();
    set({ frames: newFrames, selectedLayerId: newLayer.id });
  },

  moveLayer: (frameIndex, fromIndex, toIndex) => {
    const state = get();
    const frame = state.frames[frameIndex];
    if (!frame || fromIndex === toIndex) return;

    const newLayers = [...frame.layers];
    const [removed] = newLayers.splice(fromIndex, 1);
    newLayers.splice(toIndex, 0, removed);

    const newFrames = [...state.frames];
    newFrames[frameIndex] = { ...frame, layers: newLayers };

    globalBlendEngine.markAllDirty();
    set({ frames: newFrames });
  },

  updateLayer: (frameIndex, layerId, updates) => {
    const state = get();
    const frame = state.frames[frameIndex];
    if (!frame) return;

    const layer = frame.layers.find((l) => l.id === layerId);
    if (!layer) return;

    const hasVisualChange =
      'opacity' in updates ||
      'blendMode' in updates ||
      'visible' in updates ||
      'x' in updates ||
      'y' in updates ||
      'imageData' in updates;

    const needsFullRedraw =
      'visible' in updates ||
      'x' in updates ||
      'y' in updates;

    const newLayers = frame.layers.map((l) =>
      l.id === layerId ? { ...l, ...updates } : l
    );

    const newFrames = [...state.frames];
    newFrames[frameIndex] = { ...frame, layers: newLayers };

    if (hasVisualChange) {
      const updatedLayer = newLayers.find((l) => l.id === layerId);
      if (needsFullRedraw) {
        globalBlendEngine.markAllDirty();
      } else if (updatedLayer) {
        globalBlendEngine.markLayerDirty(layerId, updatedLayer);
      } else {
        globalBlendEngine.markLayerDirty(layerId);
      }
    }

    set({ frames: newFrames });
  },

  setLayerOpacity: (frameIndex, layerId, opacity) => {
    get().updateLayer(frameIndex, layerId, { opacity: Math.max(0, Math.min(1, opacity)) });
  },

  setLayerBlendMode: (frameIndex, layerId, blendMode) => {
    get().updateLayer(frameIndex, layerId, { blendMode });
  },

  setLayerVisible: (frameIndex, layerId, visible) => {
    get().updateLayer(frameIndex, layerId, { visible });
  },

  addCaption: (caption) => {
    const state = get();
    const maxFrames = Math.max(0, state.frames.length - 1);
    const newCaption: Caption = {
      id: generateId(),
      text: caption?.text || '新字幕',
      frameRange: caption?.frameRange || [0, maxFrames],
      x: caption?.x ?? state.canvasWidth / 2,
      y: caption?.y ?? state.canvasHeight - 60,
      fontSize: caption?.fontSize || 32,
      fontFamily: caption?.fontFamily || 'Arial, sans-serif',
      color: caption?.color || '#FFFFFF',
      strokeColor: caption?.strokeColor || '#000000',
      strokeWidth: caption?.strokeWidth ?? 2,
      align: caption?.align || 'center',
    };
    set({ captions: [...state.captions, newCaption] });
  },

  updateCaption: (id, updates) => {
    const state = get();
    const newCaptions = state.captions.map((c) =>
      c.id === id ? { ...c, ...updates } : c
    );
    set({ captions: newCaptions });
  },

  deleteCaption: (id) => {
    const state = get();
    set({ captions: state.captions.filter((c) => c.id !== id) });
  },

  setCrop: (crop) => set({ crop: { ...get().crop, ...crop } }),
  setExportConfig: (config) => set({ exportConfig: { ...get().exportConfig, ...config } }),

  clearAll: () => {
    globalBlendEngine.clearCache();
    set({
      frames: [],
      selectedFrameIndex: -1,
      selectedLayerId: null,
      captions: [],
      crop: defaultCrop,
      isPlaying: false,
      currentFrameIndex: 0,
      showImportDialog: false,
      showExportDialog: false,
    });
  },
}));
