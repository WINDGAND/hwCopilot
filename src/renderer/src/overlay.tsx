import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { isUsableSelection, rectFromPoints, type Point } from '../../shared/geometry';
import type { Rect } from '../../shared/types';
import './fonts.css';
import './overlay.css';

// Rough width of the hint line, used to keep it inside the viewport.
const HINT_WIDTH = 150;

function hintStyle(rect: Rect): React.CSSProperties {
  const below = rect.y + rect.height + 8;
  const top = below > window.innerHeight - 28 ? Math.max(4, rect.y - 24) : below;
  const left = Math.min(Math.max(rect.x, 8), Math.max(8, window.innerWidth - HINT_WIDTH));
  return { left, top };
}

/**
 * Transparent selection layer over the live desktop. No frozen screenshot and
 * no dimming: the page stays exactly as it was, with only a light-orange line.
 */
function OverlayApp(): JSX.Element {
  const [rect, setRect] = useState<Rect | null>(null);
  const [dragging, setDragging] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const start = useRef<Point | null>(null);
  const rectRef = useRef<Rect | null>(null);
  const confirming = useRef(false);

  useEffect(() => {
    rectRef.current = rect;
  }, [rect]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        void window.api.overlay.cancel();
        return;
      }
      if (event.key !== 'Enter') return;
      const current = rectRef.current;
      if (!current || !isUsableSelection(current) || confirming.current) return;
      confirming.current = true;
      setCapturing(true);
      // Let the compositor paint away the line and hint before the main
      // process grabs the screen. The main process also waits and fades the
      // overlay out as a second guard.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          void window.api.overlay.confirm(current).catch(() => undefined);
        });
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pointFrom = (event: React.PointerEvent<HTMLDivElement>): Point => ({
    x: event.clientX,
    y: event.clientY
  });

  const endDrag = (): void => {
    start.current = null;
    setDragging(false);
  };

  return (
    <div
      className="overlay"
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (event.button === 2) {
          void window.api.overlay.cancel();
          return;
        }
        if (event.button !== 0 || confirming.current) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const point = pointFrom(event);
        start.current = point;
        setDragging(true);
        setRect({ ...point, width: 0, height: 0 });
      }}
      onPointerMove={(event) => {
        const origin = start.current;
        if (!origin) return;
        setRect(rectFromPoints(origin, pointFrom(event)));
      }}
      onPointerUp={(event) => {
        if (event.button !== 0) return;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        endDrag();
      }}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
    >
      {!capturing && rect && rect.width > 0 && rect.height > 0 ? (
        <div
          className="selection"
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        />
      ) : null}
      {!capturing && !dragging && rect && isUsableSelection(rect) ? (
        <div className="hint" style={hintStyle(rect)}>
          Enter 确认 · Esc 取消
        </div>
      ) : null}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<OverlayApp />);
