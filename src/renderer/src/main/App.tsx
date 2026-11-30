import React, { useCallback, useEffect, useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';
import { Onboarding } from './Onboarding';
import { Libraries } from './Libraries';
import { Settings } from './Settings';

type Tab = 'libraries' | 'settings';

export function App(): JSX.Element {
  const [boot, setBoot] = useState<BootstrapState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('libraries');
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
    return <main className="loading">{bootError ? `加载失败：${bootError}` : '加载中…'}</main>;
  }
  if (onboarding === null) return <main className="loading">加载中…</main>;
  if (onboarding) {
    return (
      <Onboarding
        boot={boot}
        onDone={async () => {
          setOnboarding(false);
          await refresh();
        }}
      />
    );
  }

  return (
    <main className="app">
      <nav className="tabs">
        <button className={tab === 'libraries' ? 'active' : ''} onClick={() => setTab('libraries')}>
          资料库
        </button>
        <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
          设置
        </button>
      </nav>
      <section className="content">
        {tab === 'libraries' ? <Libraries boot={boot} refresh={refresh} /> : <Settings boot={boot} refresh={refresh} />}
      </section>
    </main>
  );
}
