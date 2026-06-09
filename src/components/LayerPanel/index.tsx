import { useRef } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Copy,
  Layers,
  ChevronDown,
  GripVertical,
} from 'lucide-react';
import { useEditorStore } from '@/stores/editorStore';
import { BLEND_MODES } from '@/types';
import { cn } from '@/lib/utils';

interface SortableLayerItemProps {
  id: string;
  index: number;
}

function SortableLayerItem({ id, index }: SortableLayerItemProps) {
  const {
    frames,
    selectedFrameIndex,
    selectedLayerId,
    setSelectedLayerId,
    setLayerVisible,
    setLayerOpacity,
    setLayerBlendMode,
    updateLayer,
    deleteLayer,
    duplicateLayer,
  } = useEditorStore();

  const frame = frames[selectedFrameIndex];
  const layer = frame?.layers?.find((l) => l.id === id);
  const isSelected = id === selectedLayerId;
  const thumbnailRef = useRef<HTMLCanvasElement>(null);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const renderThumbnail = () => {
    const canvas = thumbnailRef.current;
    if (!canvas || !layer) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.putImageData(layer.imageData, 0, 0);
  };

  requestAnimationFrame(renderThumbnail);

  if (!layer) return null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={() => setSelectedLayerId(id)}
      className={cn(
        'group relative flex items-center gap-2 p-2 rounded-lg cursor-pointer transition-all border-2',
        isSelected
          ? 'bg-cyan-600/20 border-cyan-500 shadow-lg shadow-cyan-500/20'
          : 'bg-slate-800/50 border-transparent hover:bg-slate-700/50 hover:border-slate-600',
        isDragging && 'opacity-50 z-50'
      )}
    >
      <div
        {...attributes}
        {...listeners}
        className="cursor-grab active:cursor-grabbing text-slate-500 hover:text-slate-300 transition-colors touch-none"
      >
        <GripVertical className="w-4 h-4" />
      </div>

      <button
        onClick={(e) => {
          e.stopPropagation();
          setLayerVisible(selectedFrameIndex, layer.id, !layer.visible);
        }}
        className="flex-shrink-0 text-slate-400 hover:text-white transition-colors"
      >
        {layer.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
      </button>

      <div className="relative flex-shrink-0">
        <canvas
          ref={thumbnailRef}
          width={layer.width}
          height={layer.height}
          className="w-10 h-10 object-contain rounded bg-slate-900"
          style={{ imageRendering: 'pixelated' }}
        />
      </div>

      <div className="flex-1 min-w-0">
        <input
          type="text"
          value={layer.name}
          onChange={(e) => updateLayer(selectedFrameIndex, layer.id, { name: e.target.value })}
          onClick={(e) => e.stopPropagation()}
          className="w-full bg-transparent text-sm text-slate-200 focus:outline-none focus:bg-slate-900 rounded px-1 py-0.5"
        />
      </div>

      <div className="flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <button
          onClick={(e) => {
            e.stopPropagation();
            duplicateLayer(selectedFrameIndex, layer.id);
          }}
          className="p-1 hover:bg-slate-600 text-slate-400 hover:text-cyan-400 rounded transition-colors"
          title="复制图层"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            deleteLayer(selectedFrameIndex, layer.id);
          }}
          disabled={frame?.layers.length <= 1}
          className="p-1 hover:bg-slate-600 text-slate-400 hover:text-orange-400 rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          title="删除图层"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

function LayerProperties() {
  const { frames, selectedFrameIndex, selectedLayerId, setLayerOpacity, setLayerBlendMode } =
    useEditorStore();

  const frame = frames[selectedFrameIndex];
  const layer = frame?.layers?.find((l) => l.id === selectedLayerId);

  if (!layer) return null;

  return (
    <div className="p-3 space-y-3 border-t border-slate-700">
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-xs text-slate-400">不透明度</label>
          <span className="text-xs text-slate-300 font-mono">
            {Math.round(layer.opacity * 100)}%
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={layer.opacity * 100}
          onChange={(e) => setLayerOpacity(selectedFrameIndex, layer.id, Number(e.target.value) / 100)}
          className="w-full h-1 bg-slate-700 rounded-full appearance-none cursor-pointer accent-cyan-500"
        />
      </div>

      <div>
        <label className="text-xs text-slate-400 block mb-1">混合模式</label>
        <select
          value={layer.blendMode}
          onChange={(e) =>
            setLayerBlendMode(selectedFrameIndex, layer.id, e.target.value as typeof layer.blendMode)
          }
          className="w-full px-2 py-1.5 bg-slate-900 border border-slate-600 rounded text-sm text-white focus:outline-none focus:border-cyan-500"
        >
          {BLEND_MODES.map((bm) => (
            <option key={bm.mode} value={bm.mode}>
              {bm.label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs text-slate-400 block mb-1">X 位置</label>
          <input
            type="number"
            value={layer.x}
            onChange={(e) =>
              useEditorStore.getState().updateLayer(selectedFrameIndex, layer.id, { x: Number(e.target.value) })
            }
            className="w-full px-2 py-1 bg-slate-900 border border-slate-600 rounded text-sm text-white focus:outline-none focus:border-cyan-500"
          />
        </div>
        <div>
          <label className="text-xs text-slate-400 block mb-1">Y 位置</label>
          <input
            type="number"
            value={layer.y}
            onChange={(e) =>
              useEditorStore.getState().updateLayer(selectedFrameIndex, layer.id, { y: Number(e.target.value) })
            }
            className="w-full px-2 py-1 bg-slate-900 border border-slate-600 rounded text-sm text-white focus:outline-none focus:border-cyan-500"
          />
        </div>
      </div>
    </div>
  );
}

export default function LayerPanel() {
  const { frames, selectedFrameIndex, addLayer, moveLayer } = useEditorStore();

  const frame = frames[selectedFrameIndex];
  const layers = frame?.layers || [];

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = layers.findIndex((l) => l.id === active.id);
      const newIndex = layers.findIndex((l) => l.id === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        moveLayer(selectedFrameIndex, oldIndex, newIndex);
      }
    }
  };

  const reversedLayers = [...layers].reverse();

  return (
    <div className="w-72 bg-slate-900/50 border-r border-slate-700 flex flex-col flex-shrink-0">
      <div className="p-3 border-b border-slate-700 flex items-center justify-between">
        <div className="flex items-center gap-2 text-slate-200">
          <Layers className="w-4 h-4 text-cyan-400" />
          <h3 className="text-sm font-semibold">图层</h3>
        </div>
        <span className="text-xs text-slate-500 font-mono">{layers.length} 层</span>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {layers.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 text-sm py-8">
            <div className="w-16 h-16 rounded-full bg-slate-800 flex items-center justify-center mb-3">
              <Layers className="w-8 h-8 text-slate-600" />
            </div>
            <p>暂无图层</p>
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={reversedLayers.map((l) => l.id)}
              strategy={verticalListSortingStrategy}
            >
              {reversedLayers.map((layer) => {
                const originalIndex = layers.findIndex((l) => l.id === layer.id);
                return (
                  <SortableLayerItem key={layer.id} id={layer.id} index={originalIndex} />
                );
              })}
            </SortableContext>
          </DndContext>
        )}
      </div>

      <LayerProperties />

      <div className="p-2 border-t border-slate-700 space-y-2">
        <button
          onClick={() => addLayer(selectedFrameIndex)}
          disabled={layers.length === 0}
          className="w-full flex items-center justify-center gap-1.5 py-2 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed text-slate-200 rounded-lg text-sm font-medium transition-colors"
        >
          <Plus className="w-4 h-4" />
          新增图层
        </button>
      </div>
    </div>
  );
}
