import type { Layer, BlendMode } from '@/types';
import { cloneImageData } from './imageUtils';

type BlendFn = (src: number, dst: number) => number;

const clamp = (v: number): number => (v > 255 ? 255 : v < 0 ? 0 : v);
const toFloat = (v: number): number => v / 255;
const toByte = (v: number): number => clamp(v * 255 + 0.5);

const blendFns: Record<BlendMode, BlendFn> = {
  normal: (s) => s,

  multiply: (s, d) => (s * d) / 255,

  screen: (s, d) => s + d - (s * d) / 255,

  overlay: (s, d) => {
    const sf = toFloat(s);
    const df = toFloat(d);
    const r = df <= 0.5 ? 2 * sf * df : 1 - 2 * (1 - sf) * (1 - df);
    return toByte(r);
  },

  darken: (s, d) => (s < d ? s : d),

  lighten: (s, d) => (s > d ? s : d),

  'color-dodge': (s, d) => {
    if (s === 0) return 0;
    if (d === 255) return 255;
    const r = (d * 255) / (255 - s);
    return r > 255 ? 255 : r;
  },

  'color-burn': (s, d) => {
    if (s === 255) return 255;
    if (d === 0) return 0;
    const r = 255 - ((255 - d) * 255) / s;
    return r < 0 ? 0 : r;
  },

  'hard-light': (s, d) => {
    const sf = toFloat(s);
    const df = toFloat(d);
    const r = sf <= 0.5 ? 2 * sf * df : 1 - 2 * (1 - sf) * (1 - df);
    return toByte(r);
  },

  'soft-light': (s, d) => {
    const sf = toFloat(s);
    const df = toFloat(d);
    let r: number;
    if (sf <= 0.5) {
      r = df - (1 - 2 * sf) * df * (1 - df);
    } else {
      const sqrtD = df < 0 ? 0 : Math.sqrt(df);
      r = df + (2 * sf - 1) * (sqrtD - df);
    }
    return toByte(r);
  },

  difference: (s, d) => {
    const diff = s - d;
    return diff < 0 ? -diff : diff;
  },

  exclusion: (s, d) => s + d - (2 * s * d) / 255,
};

interface DirtyRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LayerRenderCache {
  layerId: string;
  offscreenCanvas: HTMLCanvasElement | null;
  offscreenCtx: CanvasRenderingContext2D | null;
  preparedImageData: ImageData | null;
  opacity: number;
  blendMode: BlendMode;
  x: number;
  y: number;
  visible: boolean;
  width: number;
  height: number;
  contentHash: string;
  lastDataSig: string;
}

function unionRect(a: DirtyRect | null, b: DirtyRect): DirtyRect {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const width = Math.max(a.x + a.width, b.x + b.width) - x;
  const height = Math.max(a.y + a.height, b.y + b.height) - y;
  return { x, y, width, height };
}

function intersectRect(a: DirtyRect, b: DirtyRect): DirtyRect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

function getDataSignature(data: Uint8ClampedArray, samples = 64): string {
  const len = data.length;
  if (len === 0) return 'empty';
  const step = Math.max(1, Math.floor(len / samples));
  let hash = 0;
  for (let i = 0; i < len; i += step) {
    hash = ((hash << 5) - hash + data[i]) | 0;
  }
  return hash.toString(36) + '-' + len;
}

export class LayerBlendEngine {
  private compositeCanvas: HTMLCanvasElement;
  private compositeCtx: CanvasRenderingContext2D;
  private layerCaches = new Map<string, LayerRenderCache>();
  private dirtyLayers = new Set<string>();
  private dirtyRect: DirtyRect | null = null;
  private dirtyAll = true;
  private lastRenderKey = '';
  private lastRenderResult: ImageData | null = null;
  private frameCache = new Map<string, ImageData>();
  private maxFrameCacheSize = 30;

  constructor() {
    this.compositeCanvas = document.createElement('canvas');
    const ctx = this.compositeCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas context not available');
    this.compositeCtx = ctx;
  }

  markAllDirty() {
    this.dirtyAll = true;
    this.dirtyLayers.clear();
    this.dirtyRect = null;
    this.lastRenderKey = '';
    this.lastRenderResult = null;
  }

  markLayerDirty(layerId: string, layer?: Layer) {
    this.dirtyLayers.add(layerId);
    this.lastRenderKey = '';
    this.lastRenderResult = null;
    if (layer) {
      const layerRect: DirtyRect = {
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
      };
      this.dirtyRect = unionRect(this.dirtyRect, layerRect);
    }
  }

  private getLayerContentHash(layer: Layer): string {
    const sig = getDataSignature(layer.imageData.data);
    return `${layer.id}-${layer.opacity.toFixed(3)}-${layer.blendMode}-${layer.x}-${layer.y}-${layer.visible}-${sig}`;
  }

  private getOrCreateLayerCache(layer: Layer): LayerRenderCache {
    let cache = this.layerCaches.get(layer.id);
    if (!cache) {
      const canvas = document.createElement('canvas');
      canvas.width = layer.width;
      canvas.height = layer.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      cache = {
        layerId: layer.id,
        offscreenCanvas: canvas,
        offscreenCtx: ctx,
        preparedImageData: null,
        opacity: -1,
        blendMode: 'normal',
        x: layer.x,
        y: layer.y,
        visible: layer.visible,
        width: layer.width,
        height: layer.height,
        contentHash: '',
        lastDataSig: '',
      };
      this.layerCaches.set(layer.id, cache);
    }
    if (cache.width !== layer.width || cache.height !== layer.height) {
      if (cache.offscreenCanvas) {
        cache.offscreenCanvas.width = layer.width;
        cache.offscreenCanvas.height = layer.height;
      }
      cache.width = layer.width;
      cache.height = layer.height;
    }
    return cache;
  }

  private prepareLayerCached(layer: Layer): LayerRenderCache {
    const cache = this.getOrCreateLayerCache(layer);
    const newHash = this.getLayerContentHash(layer);

    if (
      cache.contentHash === newHash &&
      cache.preparedImageData !== null &&
      !this.dirtyLayers.has(layer.id)
    ) {
      return cache;
    }

    const { width, height } = layer;
    const srcData = layer.imageData.data;
    const opacity = layer.opacity;

    let prepared: ImageData;
    if (opacity >= 1) {
      prepared = cloneImageData(layer.imageData);
    } else if (opacity <= 0) {
      prepared = new ImageData(width, height);
    } else {
      prepared = new ImageData(width, height);
      const dstData = prepared.data;
      const len = srcData.length;
      for (let i = 0; i < len; i += 4) {
        dstData[i] = srcData[i];
        dstData[i + 1] = srcData[i + 1];
        dstData[i + 2] = srcData[i + 2];
        dstData[i + 3] = (srcData[i + 3] * opacity) | 0;
      }
    }

    if (cache.offscreenCtx) {
      cache.offscreenCtx.clearRect(0, 0, width, height);
      cache.offscreenCtx.putImageData(prepared, 0, 0);
    }

    cache.preparedImageData = prepared;
    cache.opacity = layer.opacity;
    cache.blendMode = layer.blendMode;
    cache.x = layer.x;
    cache.y = layer.y;
    cache.visible = layer.visible;
    cache.contentHash = newHash;
    cache.lastDataSig = getDataSignature(layer.imageData.data);

    return cache;
  }

  private blendPixelFast(
    dst: Uint8ClampedArray,
    di: number,
    srcR: number,
    srcG: number,
    srcB: number,
    srcA: number,
    blendMode: BlendMode
  ): void {
    if (srcA === 0) return;

    const dstR = dst[di];
    const dstG = dst[di + 1];
    const dstB = dst[di + 2];
    const dstA = dst[di + 3];

    if (blendMode === 'normal') {
      if (srcA >= 255 && dstA === 0) {
        dst[di] = srcR;
        dst[di + 1] = srcG;
        dst[di + 2] = srcB;
        dst[di + 3] = 255;
        return;
      }
      if (dstA === 0) {
        dst[di] = srcR;
        dst[di + 1] = srcG;
        dst[di + 2] = srcB;
        dst[di + 3] = srcA;
        return;
      }
      const srcAf = srcA / 255;
      const dstAf = dstA / 255;
      const outA = srcAf + dstAf * (1 - srcAf);
      if (outA === 0) {
        dst[di] = 0;
        dst[di + 1] = 0;
        dst[di + 2] = 0;
        dst[di + 3] = 0;
        return;
      }
      const invOutA = 1 / outA;
      dst[di] = (srcR * srcAf + dstR * dstAf * (1 - srcAf)) * invOutA;
      dst[di + 1] = (srcG * srcAf + dstG * dstAf * (1 - srcAf)) * invOutA;
      dst[di + 2] = (srcB * srcAf + dstB * dstAf * (1 - srcAf)) * invOutA;
      dst[di + 3] = outA * 255;
      return;
    }

    const blend = blendFns[blendMode];
    const outR = blend(srcR, dstR);
    const outG = blend(srcG, dstG);
    const outB = blend(srcB, dstB);

    const srcAf = srcA / 255;
    const dstAf = dstA / 255;
    const outA = srcAf + dstAf * (1 - srcAf);

    if (outA === 0) {
      dst[di] = 0;
      dst[di + 1] = 0;
      dst[di + 2] = 0;
      dst[di + 3] = 0;
      return;
    }

    const invOutA = 1 / outA;
    dst[di] = clamp((outR * srcAf + dstR * dstAf * (1 - srcAf)) * invOutA);
    dst[di + 1] = clamp((outG * srcAf + dstG * dstAf * (1 - srcAf)) * invOutA);
    dst[di + 2] = clamp((outB * srcAf + dstB * dstAf * (1 - srcAf)) * invOutA);
    dst[di + 3] = outA * 255;
  }

  private blendNormalFast(
    dst: Uint8ClampedArray,
    di: number,
    srcR: number,
    srcG: number,
    srcB: number,
    srcA: number
  ): void {
    if (srcA === 0) return;
    if (srcA >= 255) {
      dst[di] = srcR;
      dst[di + 1] = srcG;
      dst[di + 2] = srcB;
      dst[di + 3] = 255;
      return;
    }
    const dstA = dst[di + 3];
    if (dstA === 0) {
      dst[di] = srcR;
      dst[di + 1] = srcG;
      dst[di + 2] = srcB;
      dst[di + 3] = srcA;
      return;
    }
    const srcAf = srcA / 255;
    const dstAf = dstA / 255;
    const outA = srcAf + dstAf * (1 - srcAf);
    if (outA === 0) return;
    const invOutA = 1 / outA;
    dst[di] = (srcR * srcAf + dst[di] * dstAf * (1 - srcAf)) * invOutA;
    dst[di + 1] = (srcG * srcAf + dst[di + 1] * dstAf * (1 - srcAf)) * invOutA;
    dst[di + 2] = (srcB * srcAf + dst[di + 2] * dstAf * (1 - srcAf)) * invOutA;
    dst[di + 3] = outA * 255;
  }

  renderLayers(
    layers: Layer[],
    canvasWidth: number,
    canvasHeight: number,
    baseImageData?: ImageData
  ): ImageData {
    const visibleLayers = layers.filter((l) => l.visible);

    const renderKey =
      visibleLayers.map((l) => this.getLayerContentHash(l)).join('|') +
      `-${canvasWidth}-${canvasHeight}` +
      (baseImageData ? '-' + getDataSignature(baseImageData.data) : '');

    if (!this.dirtyAll && this.dirtyLayers.size === 0 && this.lastRenderKey === renderKey && this.lastRenderResult) {
      return this.lastRenderResult;
    }

    const cached = this.frameCache.get(renderKey);
    if (cached && !this.dirtyAll && this.dirtyLayers.size === 0) {
      this.lastRenderKey = renderKey;
      this.lastRenderResult = cached;
      return cached;
    }

    if (this.compositeCanvas.width !== canvasWidth || this.compositeCanvas.height !== canvasHeight) {
      this.compositeCanvas.width = canvasWidth;
      this.compositeCanvas.height = canvasHeight;
    }

    const ctx = this.compositeCtx;

    if (this.dirtyAll || this.dirtyRect === null) {
      if (baseImageData) {
        ctx.putImageData(baseImageData, 0, 0);
      } else {
        ctx.clearRect(0, 0, canvasWidth, canvasHeight);
      }
    } else {
      const dr = this.dirtyRect;
      const clippedX = Math.max(0, dr.x);
      const clippedY = Math.max(0, dr.y);
      const clippedW = Math.min(canvasWidth - clippedX, dr.width);
      const clippedH = Math.min(canvasHeight - clippedY, dr.height);
      if (clippedW > 0 && clippedH > 0) {
        if (baseImageData) {
          const subBase = this.extractSubImageData(baseImageData, clippedX, clippedY, clippedW, clippedH);
          ctx.putImageData(subBase, clippedX, clippedY);
        } else {
          ctx.clearRect(clippedX, clippedY, clippedW, clippedH);
        }
      }
    }

    let result: ImageData;
    let dstData: Uint8ClampedArray;
    let workOnFullImage = true;
    let workX = 0;
    let workY = 0;
    let workW = canvasWidth;
    let workH = canvasHeight;

    if (!this.dirtyAll && this.dirtyRect !== null && visibleLayers.length > 0) {
      const fullRect: DirtyRect = { x: 0, y: 0, width: canvasWidth, height: canvasHeight };
      const affected = intersectRect(fullRect, this.dirtyRect);
      if (affected) {
        workX = affected.x;
        workY = affected.y;
        workW = affected.width;
        workH = affected.height;
        workOnFullImage = false;
      }
    }

    if (workOnFullImage) {
      result = ctx.getImageData(0, 0, canvasWidth, canvasHeight);
      dstData = result.data;
    } else {
      result = ctx.getImageData(0, 0, canvasWidth, canvasHeight);
      dstData = result.data;
    }

    for (let li = 0; li < visibleLayers.length; li++) {
      const layer = visibleLayers[li];
      const cache = this.prepareLayerCached(layer);
      const srcData = cache.preparedImageData!.data;
      const srcW = layer.width;
      const srcH = layer.height;
      const offsetX = layer.x;
      const offsetY = layer.y;

      let startX = Math.max(workX, offsetX);
      let startY = Math.max(workY, offsetY);
      let endX = Math.min(workX + workW, offsetX + srcW);
      let endY = Math.min(workY + workH, offsetY + srcH);

      if (startX >= endX || startY >= endY) continue;

      if (!workOnFullImage) {
        const layerRect: DirtyRect = { x: offsetX, y: offsetY, width: srcW, height: srcH };
        const layerWork = intersectRect(layerRect, { x: workX, y: workY, width: workW, height: workH });
        if (!layerWork) continue;
        startX = layerWork.x;
        startY = layerWork.y;
        endX = layerWork.x + layerWork.width;
        endY = layerWork.y + layerWork.height;
      }

      const isNormalFullOpaque = layer.blendMode === 'normal' && layer.opacity >= 1;

      if (isNormalFullOpaque) {
        for (let y = startY; y < endY; y++) {
          const srcY = y - offsetY;
          const dstYBase = y * canvasWidth;
          const srcYBase = srcY * srcW;
          for (let x = startX; x < endX; x++) {
            const srcX = x - offsetX;
            const si = (srcYBase + srcX) * 4;
            const srcA = srcData[si + 3];
            if (srcA === 0) continue;
            const di = (dstYBase + x) * 4;
            if (srcA >= 255) {
              dstData[di] = srcData[si];
              dstData[di + 1] = srcData[si + 1];
              dstData[di + 2] = srcData[si + 2];
              dstData[di + 3] = 255;
            } else {
              this.blendNormalFast(dstData, di, srcData[si], srcData[si + 1], srcData[si + 2], srcA);
            }
          }
        }
      } else {
        const blendMode = layer.blendMode;
        for (let y = startY; y < endY; y++) {
          const srcY = y - offsetY;
          const dstYBase = y * canvasWidth;
          const srcYBase = srcY * srcW;
          for (let x = startX; x < endX; x++) {
            const srcX = x - offsetX;
            const si = (srcYBase + srcX) * 4;
            const srcA = srcData[si + 3];
            if (srcA === 0) continue;
            const di = (dstYBase + x) * 4;
            this.blendPixelFast(
              dstData,
              di,
              srcData[si],
              srcData[si + 1],
              srcData[si + 2],
              srcA,
              blendMode
            );
          }
        }
      }
    }

    this.dirtyAll = false;
    this.dirtyLayers.clear();
    this.dirtyRect = null;

    this.lastRenderKey = renderKey;
    this.lastRenderResult = result;
    this.frameCache.set(renderKey, result);

    if (this.frameCache.size > this.maxFrameCacheSize) {
      const firstKey = this.frameCache.keys().next().value;
      if (firstKey !== undefined) {
        this.frameCache.delete(firstKey);
      }
    }

    return result;
  }

  private extractSubImageData(src: ImageData, x: number, y: number, w: number, h: number): ImageData {
    if (x === 0 && y === 0 && w === src.width && h === src.height) {
      return src;
    }
    const result = new ImageData(w, h);
    const srcData = src.data;
    const dstData = result.data;
    for (let row = 0; row < h; row++) {
      const srcRowStart = ((y + row) * src.width + x) * 4;
      const dstRowStart = row * w * 4;
      for (let col = 0; col < w * 4; col++) {
        dstData[dstRowStart + col] = srcData[srcRowStart + col];
      }
    }
    return result;
  }

  clearCache() {
    this.layerCaches.clear();
    this.frameCache.clear();
    this.dirtyAll = true;
    this.dirtyLayers.clear();
    this.dirtyRect = null;
    this.lastRenderKey = '';
    this.lastRenderResult = null;
  }

  getStats() {
    return {
      layerCacheCount: this.layerCaches.size,
      frameCacheCount: this.frameCache.size,
      dirtyLayerCount: this.dirtyLayers.size,
      dirtyAll: this.dirtyAll,
      hasDirtyRect: this.dirtyRect !== null,
    };
  }
}

export const globalBlendEngine = new LayerBlendEngine();
