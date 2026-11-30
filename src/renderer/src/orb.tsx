import React from 'react';
import { createRoot } from 'react-dom/client';
import './orb.css';

function BrandMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <path d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4M18.7 5.3 5.3 18.7" />
    </svg>
  );
}

/**
 * The shell is an OS drag region; only the inner core is clickable, so a click
 * opens the input bar while a drag from anywhere else moves the orb.
 */
function OrbApp(): JSX.Element {
  return (
    <div className="orb" title="拖动移动 · 点击中心打开输入栏">
      <button
        type="button"
        className="orb-core"
        aria-label="打开输入栏"
        onClick={() => window.api.orb.activate()}
      >
        <BrandMark />
      </button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<OrbApp />);
