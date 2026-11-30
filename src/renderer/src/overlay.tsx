import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { OverlayInit } from '../../shared/ipc';
import { rectFromPoints, type Point } from '../../shared/geometry';
import type { Rect } from '../../shared/types';
import './fonts.css';
import './overlay.css';

function OverlayApp(): JSX.Element | null {
  const [init, setInit] = useState<OverlayInit | null>(null);
  const [start, setStart] = useState<Point | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);

  useEffect(() => {
    void window.api.overlay.getInit().then(setInit);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        void window.api.overlay.cancel();
      } else if (event.key === 'Enter' && rect && rect.width >= 5 && rect.height >= 5) {
        void window.api.overlay.confirm(rect);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rect]);

  if (!init) return null;

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (event.button === 2) {
          void window.api.overlay.cancel();
          return;
        }
        if (event.button !== 0) return;
        const point = { x: event.clientX, y: event.clientY };
        setStart(point);
        setRect({ ...point, width: 0, height: 0 });
      }}
      onMouseMove={(event) => {
        if (start) setRect(rectFromPoints(start, { x: event.clientX, y: event.clientY }));
      }}
      onMouseUp={(event) => {
        if (event.button === 0) setStart(null);
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <img className="shot" src={init.dataUrl} alt="" draggable={false} />
      {rect && rect.width > 0 && rect.height > 0 && (
        <div
          className="selection"
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        >
          <span className="size">
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </span>
        </div>
      )}
      <div className="hint">
        {rect && rect.width >= 5 ? (
          <>
            <kbd>Enter</kbd> 确认 <kbd>Esc</kbd> 取消 · 重新拖拽可调整
          </>
        ) : (
          <>
            拖拽框选题目 <kbd>Esc</kbd> 取消
          </>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<OverlayApp />);
