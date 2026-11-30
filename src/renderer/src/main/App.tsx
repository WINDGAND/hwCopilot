import React, { useCallback, useEffect, useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';
import { Onboarding } from './Onboarding';
import { Libraries } from './Libraries';
import { Settings } from './Settings';
import { Chat } from './Chat';
import { History } from './History';

type Tab = 'chat' | 'libraries' | 'history' | 'settings';

const NAV: Array<{ key: Tab; eyebrow: string; label: string }> = [
  { key: 'chat', eyebrow: 'Chat', label: '聊天' },
  { key: 'libraries', eyebrow: 'Library', label: '资料库' },
  { key: 'history', eyebrow: 'History', label: '历史' },
  { key: 'settings', eyebrow: 'Settings', label: '设置' }
];

function BrandMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <path d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4M18.7 5.3 5.3 18.7" />
    </svg>
  );
}

function NavIcon({ tab }: { tab: Tab }): JSX.Element {
  const common = {
    width: 15,
    height: 15,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true
  };
  if (tab === 'chat') {
    return (
      <svg {...common}>
        <path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-1.5 1.5v-10A8.5 8.5 0 0 1 11 3h1a8.5 8.5 0 0 1 8.5 8.5Z" />
      </svg>
    );
  }
  if (tab === 'libraries') {
    return (
      <svg {...common}>
        <path d="M4 4.5h5.5v15H4zM14.5 4.5H20v15h-5.5z" />
        <path d="M6.7 8h.1M17.2 8h.1" />
      </svg>
    );
  }
  if (tab === 'history') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5V12l3 2" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </svg>
  );
}

export function App(): JSX.Element {
  const [boot, setBoot] = useState<BootstrapState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('chat');
  const [onboarding, setOnboarding] = useState<boolean | null>(null);

  const refresh = useCallback(async () => {
    try {
      setBoot(await window.api.main.bootstrap());
      setBootError(null);
    } catch (error) {
      setBootError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const off = window.api.main.onStateChanged(() => void refresh());
    return off;
  }, [refresh]);

  useEffect(() => {
    if (!boot || onboarding !== null) return;
    setOnboarding(
      !boot.hasApiKey ||
        !boot.config.models.chatModel ||
        !boot.config.models.visionModel ||
        !boot.config.models.embeddingModel
    );
  }, [boot, onboarding]);

  if (!boot) {
    return <main className="loading">{bootError ? `加载失败：${bootError}` : 'Loading'}</main>;
  }
  if (bootError) {
    return <main className="loading">加载失败：{bootError}</main>;
  }
  if (onboarding === null) return <main className="loading">Loading</main>;
  if (onboarding) {
    return (
      <Onboarding
        boot={boot}
        refresh={refresh}
        onDone={async () => {
          setOnboarding(false);
          await refresh();
        }}
      />
    );
  }

  return (
    <main className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <BrandMark />
          </span>
          <span className="brand-word">hwCopilot</span>
        </div>

        <nav className="nav" aria-label="主导航">
          {NAV.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`nav-item ${tab === item.key ? 'active' : ''}`}
              aria-current={tab === item.key ? 'page' : undefined}
              onClick={() => setTab(item.key)}
            >
              <span className="nav-icon">
                <NavIcon tab={item.key} />
              </span>
              <span className="nav-text">
                <span className="nav-eyebrow">{item.eyebrow}</span>
                <span className="nav-label">{item.label}</span>
              </span>
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          <span className="eyebrow">快捷键</span>
          <span className="hotkey">
            <kbd>{boot.config.hotkeys.capture}</kbd> 框选截图
          </span>
          <span className="hotkey">
            <kbd>{boot.config.hotkeys.input}</kbd> 打开输入栏
          </span>
        </div>
      </aside>

      <section className="content">
        {tab === 'chat' ? <Chat boot={boot} refresh={refresh} /> : null}
        {tab === 'libraries' ? <Libraries boot={boot} refresh={refresh} /> : null}
        {tab === 'history' ? <History /> : null}
        {tab === 'settings' ? <Settings boot={boot} refresh={refresh} /> : null}
      </section>
    </main>
  );
}
