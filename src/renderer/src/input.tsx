import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { InputInit } from '../../shared/ipc';
import './fonts.css';
import './input.css';

function InputApp(): JSX.Element {
  const [image, setImage] = useState<string | null>(null);
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);

  const focusField = (): void => {
    window.setTimeout(() => field.current?.focus(), 30);
  };

  useEffect(() => {
    void window.api.input.getInit().then((init: InputInit) => {
      setImage(init.imageDataUrl);
      focusField();
    });
    const off = window.api.input.onShow((init) => {
      setImage(init.imageDataUrl);
      setText('');
      focusField();
    });
    return off;
  }, []);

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

  return (
    <div className="input-bar">
      {image && <img className="thumb" src={image} alt="" />}
      <div className="field">
        <textarea
          ref={field}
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
        <div className="hint">
          <kbd>Enter</kbd> 发送 <kbd>Shift</kbd>+<kbd>Enter</kbd> 换行 <kbd>Esc</kbd> 取消
        </div>
      </div>
      <button className="send" onClick={send} disabled={!canSend}>发送</button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<InputApp />);
