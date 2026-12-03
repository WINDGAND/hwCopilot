import React, { useEffect, useRef, useState } from 'react';

const MIN_SCALE = 0.5;
const MAX_SCALE = 6;

interface View {
  scale: number;
  x: number;
  y: number;
}

const RESET: View = { scale: 1, x: 0, y: 0 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function ImagePreview({
  src,
  alt,
  onClose
}: {
  src: string;
  alt: string;
  onClose: () => void;
}): JSX.Element {
  const [view, setView] = useState<View>(RESET);
  const [dragging, setDragging] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    onBackdrop: boolean;
    moved: boolean;
  } | null>(null);

  const zoomAt = (clientX: number, clientY: number, factor: number): void => {
    const rect = stage.current?.getBoundingClientRect();
    setView((current) => {
      const scale = clamp(current.scale * factor, MIN_SCALE, MAX_SCALE);
      if (scale === current.scale) return current;
      const ratio = scale / current.scale;
      if (!rect) return { ...current, scale };
      // Keep the point under the cursor stationary while zooming.
      const px = clientX - (rect.left + rect.width / 2);
      const py = clientY - (rect.top + rect.height / 2);
      return {
        scale,
        x: px - (px - current.x) * ratio,
        y: py - (py - current.y) * ratio
      };
    });
  };

  const zoomCenter = (factor: number): void => {
    const rect = stage.current?.getBoundingClientRect();
    if (!rect) return;
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
  };

  const zoomAtRef = useRef(zoomAt);
  zoomAtRef.current = zoomAt;

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      zoomAtRef.current(event.clientX, event.clientY, event.deltaY < 0 ? 1.12 : 1 / 1.12);
    };
    element.addEventListener('wheel', onWheel, { passive: false });

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === '+' || event.key === '=') {
        zoomAtRef.current(
          element.getBoundingClientRect().left + element.clientWidth / 2,
          element.getBoundingClientRect().top + element.clientHeight / 2,
          1.25
        );
      } else if (event.key === '-') {
        zoomAtRef.current(
          element.getBoundingClientRect().left + element.clientWidth / 2,
          element.getBoundingClientRect().top + element.clientHeight / 2,
          1 / 1.25
        );
      } else if (event.key === '0') {
        setView(RESET);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      element.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    if ((event.target as Element).closest('button')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: view.x,
      originY: view.y,
      onBackdrop: event.target === event.currentTarget,
      moved: false
    };
    setDragging(true);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (!current.moved && Math.abs(dx) + Math.abs(dy) > 4) current.moved = true;
    if (!current.moved) return;
    setView((value) => ({ ...value, x: current.originX + dx, y: current.originY + dy }));
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (!current.moved && current.onBackdrop) onClose();
  };

  return (
    <div
      ref={stage}
      className={`image-preview ${dragging ? 'dragging' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="截图预览"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
        onDoubleClick={() => setView((value) => (value.scale === 1 ? { scale: 2.5, x: 0, y: 0 } : RESET))}
      />

      <div className="image-preview-controls">
        <button type="button" aria-label="缩小" onClick={() => zoomCenter(1 / 1.25)}>
          −
        </button>
        <span className="image-preview-scale">{Math.round(view.scale * 100)}%</span>
        <button type="button" aria-label="放大" onClick={() => zoomCenter(1.25)}>
          +
        </button>
        <button type="button" onClick={() => setView(RESET)}>
          重置
        </button>
        <button type="button" onClick={onClose}>
          关闭
        </button>
      </div>

      <p className="image-preview-hint">滚轮缩放 · 拖动移动 · 双击快速放大 · Esc 关闭</p>
    </div>
  );
}
