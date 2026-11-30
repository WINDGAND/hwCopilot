import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { PanelColor } from '../../shared/ipc';
import type { PanelState } from '../../shared/types';
import './fonts.css';
import './panel.css';

function PanelApp(): JSX.Element {
  const [state, setState] = useState<PanelState | null>(null);
  const [color, setColor] = useState<PanelColor>({
    color: 'white',
    strongOutline: false,
    backdropOpacity: 0
  });
  const root = useRef<HTMLDivElement>(null);
  const interactive = useRef(false);
  const stateMessageId = useRef<string | null>(null);

  const resetInteractive = (): void => {
    if (interactive.current) {
      interactive.current = false;
      window.api.panel.setInteractive(false);
    }
  };

  useEffect(() => {
    const applyState = (value: PanelState): void => {
      // A new panel message starts a fresh interaction session; never inherit
      // the previous panel's click-through state.
      if (stateMessageId.current !== value.messageId) {
        stateMessageId.current = value.messageId;
        resetInteractive();
      }
      setState(value);
    };
    const offState = window.api.panel.onState((value) => applyState(value as PanelState));
    const offColor = window.api.panel.onColor((value) => setColor(value as PanelColor));
    void window.api.panel.getState().then((snapshot) => {
      if (snapshot.state) applyState(snapshot.state as PanelState);
      if (snapshot.color) setColor(snapshot.color as PanelColor);
    });
    return () => {
      offState();
      offColor();
    };
  }, []);

  useEffect(() => {
    const onVisibility = (): void => {
      // The main process hides the window with hide(); restore click-through.
      if (document.hidden) resetInteractive();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      window.api.panel.resize(element.scrollHeight + 8);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const updateInteractive = (value: boolean): void => {
      if (interactive.current === value) return;
      interactive.current = value;
      window.api.panel.setInteractive(value);
    };
    const onMove = (event: MouseEvent): void => {
      const target = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
      updateInteractive(Boolean(target?.closest('[data-interactive]')));
    };
    const onLeave = (): void => updateInteractive(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseleave', onLeave);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseleave', onLeave);
    };
  }, []);

  if (!state) return <div ref={root} />;

  const foreground = color.color === 'white' ? '#ffffff' : '#111111';
  const outline =
    color.color === 'white'
      ? color.strongOutline
        ? '0 0 1px rgba(0,0,0,0.95), 0 0 3px rgba(0,0,0,0.85)'
        : '0 1px 2px rgba(0,0,0,0.9)'
      : color.strongOutline
        ? '0 0 1px rgba(255,255,255,0.95), 0 0 3px rgba(255,255,255,0.85)'
        : '0 1px 2px rgba(255,255,255,0.9)';
  const scrim =
    color.color === 'white'
      ? `rgba(0, 0, 0, ${color.backdropOpacity})`
      : `rgba(255, 255, 255, ${color.backdropOpacity})`;

  return (
    <div
      ref={root}
      className="panel"
      style={{ color: foreground, textShadow: outline, background: scrim }}
    >
      <div className="drag-handle" data-interactive title="拖动">
        <i />
        <i />
        <i />
      </div>

      <div className="controls" data-interactive>
        <button data-interactive onClick={() => window.api.panel.copy()}>
          {state.copied ? '已复制' : '复制'}
        </button>
        <button data-interactive onClick={() => window.api.panel.openMain()}>
          主窗
        </button>
        <button data-interactive aria-label="关闭" onClick={() => window.api.panel.close()}>
          ×
        </button>
      </div>

      {state.answer ? <div className="answer">{state.answer}</div> : null}
      {!state.answer && state.phase === 'streaming' ? <div className="status">识别、检索、生成中…</div> : null}
      {state.analysis ? <div className="analysis">{state.analysis}</div> : null}

      {state.citations.length > 0 ? (
        <div className="citations">
          {state.citations.map((citation, index) => (
            <button
              key={`${citation.fileName}-${index}`}
              data-interactive
              className={citation.valid ? 'citation' : 'citation invalid'}
              onClick={() => window.api.panel.openMain()}
            >
              {citation.libraryName ? `${citation.libraryName}/` : ''}
              {citation.fileName}
              {citation.pages.length > 0 ? ` 第 ${citation.pages.join(', ')} 页` : ''}
            </button>
          ))}
        </div>
      ) : null}

      {state.retrievalFailed ? <div className="status">检索失败，本回答未使用资料</div> : null}
      {state.copied ? <div className="status">已复制到剪贴板</div> : null}
      {state.phase === 'error' ? <div className="status error">{state.error ?? '生成失败'}</div> : null}
      {state.phase === 'incomplete' ? <div className="status error">答案不完整，未写入剪贴板</div> : null}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<PanelApp />);
