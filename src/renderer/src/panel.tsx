import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import type { PanelColor } from '../../shared/ipc';
import type { ResizeEdge } from '../../shared/geometry';
import { splitMath } from '../../shared/math';
import type { PanelState } from '../../shared/types';
import './fonts.css';
import './panel.css';

// Until the first sample arrives, assume a light page: the card is paper.
const DEFAULT_COLOR: PanelColor = { color: 'black', strongOutline: false, backdropOpacity: 0 };

const HANDLES: ResizeEdge[] = ['left', 'right', 'top', 'bottom', 'top-right', 'bottom-right'];

/** Plain text with \(...\), \[...\], $...$ and $$...$$ rendered by KaTeX. */
function RichText({ text }: { text: string }): JSX.Element {
  const segments = React.useMemo(() => splitMath(text), [text]);
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.type === 'text') return <React.Fragment key={index}>{segment.text}</React.Fragment>;
        const html = katex.renderToString(segment.tex, {
          displayMode: segment.display,
          throwOnError: false,
          strict: false,
          output: 'html'
        });
        return segment.display ? (
          <div key={index} className="math math-display" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <span key={index} className="math" dangerouslySetInnerHTML={{ __html: html }} />
        );
      })}
    </>
  );
}

function headerLabel(state: PanelState): string {
  if (state.phase === 'streaming') {
    if (state.answer) return '生成中…';
    return state.thinking ? '模型思考中…' : '识别、检索、生成中…';
  }
  if (state.phase === 'error') return '生成失败';
  if (state.phase === 'incomplete') return '答案不完整';
  return state.copied ? '已复制到剪贴板' : '答案已生成';
}

/**
 * One answer card: a paper surface with a header that doubles as the drag
 * handle, edge handles for resizing, and text that streams in as it is
 * generated.
 */
function PanelApp(): JSX.Element {
  const [state, setState] = useState<PanelState | null>(null);
  const [color, setColor] = useState<PanelColor>(DEFAULT_COLOR);
  const [followUp, setFollowUp] = useState('');
  const followField = useRef<HTMLInputElement>(null);
  const measured = useRef<HTMLDivElement>(null);
  const interactive = useRef(false);
  const stateMessageId = useRef<string | null>(null);
  const dragging = useRef(false);
  const resizing = useRef(false);

  const resetInteractive = (): void => {
    if (interactive.current) {
      interactive.current = false;
      window.api.panel.setInteractive(false);
    }
  };

  useEffect(() => {
    const applyState = (value: PanelState): void => {
      // A new panel message starts a fresh interaction session.
      if (stateMessageId.current !== value.messageId) {
        stateMessageId.current = value.messageId;
        resetInteractive();
        setFollowUp('');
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
      if (document.hidden) resetInteractive();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const element = measured.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      // The window fits the content unless the user has sized it; the main
      // process decides which of the two applies.
      window.api.panel.resize(element.offsetHeight + 8);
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

  if (!state) return <div className="frame" />;

  // Sampled text colour white means the page behind the card is dark.
  const backdrop = color.color === 'white' ? 'dark' : 'light';

  const onHeadDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = true;
    window.api.panel.dragStart(event.screenX, event.screenY);
  };
  const onHeadMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (dragging.current) window.api.panel.dragMove(event.screenX, event.screenY);
  };
  const endHeadDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragging.current) return;
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    window.api.panel.dragEnd();
  };

  const handleDown = (edge: ResizeEdge) => (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizing.current = true;
    window.api.panel.resizeStart(edge, event.screenX, event.screenY);
  };
  const handleMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (resizing.current) window.api.panel.resizeMove(event.screenX, event.screenY);
  };
  const handleEnd = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!resizing.current) return;
    resizing.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    window.api.panel.resizeEnd();
  };

  return (
    <div className="frame" data-interactive>
      <div className="panel" data-interactive data-backdrop={backdrop}>
        <div ref={measured} className="card">
          <header
            className="card-head"
            title="拖动可移动"
            onPointerDown={onHeadDown}
            onPointerMove={onHeadMove}
            onPointerUp={endHeadDrag}
            onPointerCancel={endHeadDrag}
            onLostPointerCapture={endHeadDrag}
          >
            <span className="grip" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className={`phase ${state.phase}`}>{headerLabel(state)}</span>
            <span className="head-actions">
              <button
                type="button"
                disabled={!state.answer || state.phase === 'streaming'}
                onClick={() => window.api.panel.copy()}
              >
                {state.copied ? '已复制' : '复制'}
              </button>
              <button type="button" aria-label="关闭" onClick={() => window.api.panel.close()}>
                ×
              </button>
            </span>
          </header>

          <div className="body">
            {state.answer ? (
              <div className="answer">
                <RichText text={state.answer} />
              </div>
            ) : null}
            {state.analysis ? (
              <div className="analysis">
                <RichText text={state.analysis} />
              </div>
            ) : null}

            {state.citations.length > 0 ? (
              <div className="citations">
                {state.citations.map((citation, index) => (
                  <button
                    key={`${citation.fileName}-${index}`}
                    type="button"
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

            {state.retrievalFailed ? <p className="note">检索失败，本回答未使用资料</p> : null}
            {state.phase === 'error' ? <p className="note error">{state.error ?? '生成失败'}</p> : null}
            {state.phase === 'incomplete' ? <p className="note error">答案不完整，未写入剪贴板</p> : null}
          </div>

          <footer className="card-foot">
            <input
              ref={followField}
              className="follow-up"
              type="text"
              value={followUp}
              disabled={state.phase === 'streaming'}
              placeholder="追问…"
              onPointerDown={() => window.api.panel.focusInput()}
              onChange={(event) => setFollowUp(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key !== 'Enter') return;
                event.preventDefault();
                const text = followUp.trim();
                if (!text || state.phase === 'streaming') return;
                setFollowUp('');
                window.api.panel.followUp(text);
              }}
            />
            <button
              type="button"
              className="follow-send"
              disabled={!followUp.trim() || state.phase === 'streaming'}
              onClick={() => {
                const text = followUp.trim();
                if (!text || state.phase === 'streaming') return;
                setFollowUp('');
                window.api.panel.followUp(text);
              }}
            >
              追问
            </button>
            <button type="button" className="link" onClick={() => window.api.panel.openMain()}>
              主窗
            </button>
          </footer>
        </div>
      </div>

      {HANDLES.map((edge) => (
        <div
          key={edge}
          className={`resize-handle ${edge}`}
          data-interactive
          aria-hidden="true"
          onPointerDown={handleDown(edge)}
          onPointerMove={handleMove}
          onPointerUp={handleEnd}
          onPointerCancel={handleEnd}
          onLostPointerCapture={handleEnd}
        />
      ))}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<PanelApp />);
