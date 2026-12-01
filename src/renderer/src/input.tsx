import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { InputInit } from '../../shared/ipc';
import type { ResizeEdge } from '../../shared/geometry';
import './fonts.css';
import './input.css';

const FALLBACK_MAX_HEIGHT = 420;

function InputApp(): JSX.Element {
  const [image, setImage] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [maxHeight, setMaxHeight] = useState(FALLBACK_MAX_HEIGHT);
  const [theme, setTheme] = useState<InputInit['theme']>('light');
  const [outline, setOutline] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const resize = useRef<{ pointerId: number } | null>(null);
  const measureRaf = useRef<number | null>(null);
  const lastSent = useRef(-1);

  const focusField = (): void => {
    window.setTimeout(() => field.current?.focus(), 30);
  };

  const measure = useCallback((): void => {
    const area = field.current;
    const barEl = bar.current;
    const footerEl = footer.current;
    if (!area || !barEl || !footerEl) return;

    const barStyle = getComputedStyle(barEl);
    const chrome =
      parseFloat(barStyle.paddingTop) +
      parseFloat(barStyle.paddingBottom) +
      parseFloat(barStyle.borderTopWidth) +
      parseFloat(barStyle.borderBottomWidth);
    const gap = parseFloat(barStyle.rowGap) || 0;
    const footerHeight = footerEl.offsetHeight;
    const lineHeight = parseFloat(getComputedStyle(area).lineHeight) || 21;

    // Collapse the textarea to zero so scrollHeight reports what the text
    // actually needs, independent of the current flex box.
    const previousHeight = area.style.height;
    const previousOverflow = area.style.overflowY;
    area.style.height = '0px';
    area.style.overflowY = 'hidden';
    const contentHeight = area.scrollHeight;
    area.style.height = previousHeight;
    area.style.overflowY = previousOverflow;

    const maxContent = Math.max(lineHeight, maxHeight - chrome - footerHeight - gap);
    const applied = Math.min(contentHeight, maxContent);
    area.style.height = `${applied}px`;
    area.style.overflowY = contentHeight > maxContent ? 'auto' : 'hidden';

    const desired = Math.ceil(chrome + footerHeight + gap + applied);
    if (desired !== lastSent.current) {
      lastSent.current = desired;
      window.api.input.autoHeight(desired);
    }
  }, [maxHeight]);

  const measureRef = useRef(measure);
  measureRef.current = measure;

  const schedule = useCallback((): void => {
    if (measureRaf.current !== null) cancelAnimationFrame(measureRaf.current);
    measureRaf.current = requestAnimationFrame(() => {
      measureRaf.current = null;
      measureRef.current();
    });
  }, []);

  const applyInit = (init: InputInit): void => {
    setImage(init.imageDataUrl);
    setMaxHeight(init.maxHeight || FALLBACK_MAX_HEIGHT);
    setTheme(init.theme);
    setOutline(init.outline);
  };

  useEffect(() => {
    void window.api.input.getInit().then((init: InputInit) => {
      applyInit(init);
      focusField();
    });
    const offShow = window.api.input.onShow((init) => {
      applyInit(init);
      setText('');
      lastSent.current = -1;
      focusField();
    });
    const offMeasure = window.api.input.onRemeasure(() => {
      lastSent.current = -1;
      schedule();
    });
    const onResize = (): void => schedule();
    window.addEventListener('resize', onResize);
    return () => {
      offShow();
      offMeasure();
      window.removeEventListener('resize', onResize);
      if (measureRaf.current !== null) cancelAnimationFrame(measureRaf.current);
    };
  }, [schedule]);

  useEffect(() => {
    schedule();
  }, [text, image, maxHeight, schedule]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      // Ignore Escape while an IME composition is active (keyCode 229).
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') void window.api.input.cancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const canSend = Boolean(text.trim() || image);
  const send = (): void => {
    if (!canSend) return;
    void window.api.input.send(text);
  };

  const startResize = (edge: ResizeEdge) => (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    resize.current = { pointerId: event.pointerId };
    window.api.input.resizeStart(edge, event.screenX, event.screenY);
  };

  const moveResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    const current = resize.current;
    if (!current || current.pointerId !== event.pointerId) return;
    window.api.input.resizeMove(event.screenX, event.screenY);
  };

  const endResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    const current = resize.current;
    if (!current || current.pointerId !== event.pointerId) return;
    resize.current = null;
    window.api.input.resizeEnd();
    lastSent.current = -1;
    schedule();
    focusField();
  };

  const handles = (edge: ResizeEdge): React.DOMAttributes<HTMLDivElement> => ({
    onPointerDown: startResize(edge),
    onPointerMove: moveResize,
    onPointerUp: endResize,
    onPointerCancel: endResize
  });

  return (
    <div
      className="input-bar"
      data-backdrop={theme}
      data-outline={outline ? 'true' : undefined}
      ref={bar}
    >
      <div className="editor">
        <textarea
          ref={field}
          rows={1}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              send();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              void window.api.input.cancel();
            }
          }}
          placeholder="补充要求，回车发送"
        />
      </div>

      <div className="footer" ref={footer}>
        {image && <img className="thumb" src={image} alt="" />}
        <div className="hint">Enter 发送 · Esc 取消</div>
        <button className="send" onClick={send} disabled={!canSend}>发送</button>
      </div>

      <div className="resize-handle left" aria-hidden="true" {...handles('left')} />
      <div className="resize-handle right" aria-hidden="true" {...handles('right')} />
      <div className="resize-handle top" aria-hidden="true" {...handles('top')} />
      <div className="resize-handle bottom" aria-hidden="true" {...handles('bottom')} />
      <div className="resize-handle corner" title="拖动调整大小" {...handles('top-right')} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<InputApp />);
