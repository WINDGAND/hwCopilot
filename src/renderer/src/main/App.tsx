import React, { useCallback, useEffect, useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';
import { Onboarding } from './Onboarding';
import { Libraries } from './Libraries';
import { Settings } from './Settings';
import { Chat } from './Chat';
import { History } from './History';

type Tab = 'chat' | 'libraries' | 'history' | 'settings';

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
    return <main className="loading">{bootError ? `加载失败：${bootError}` : '加载中…'}</main>;
  }
  if (bootError) {
    return <main className="loading">加载失败：{bootError}</main>;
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
        {(
          [
            ['chat', '聊天'],
            ['libraries', '资料库'],
            ['history', '历史'],
            ['settings', '设置']
          ] as Array<[Tab, string]>
        ).map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>
      <section className="content">
        {tab === 'chat' ? <Chat boot={boot} refresh={refresh} /> : null}
        {tab === 'libraries' ? <Libraries boot={boot} refresh={refresh} /> : null}
        {tab === 'history' ? <History /> : null}
        {tab === 'settings' ? <Settings boot={boot} refresh={refresh} /> : null}
      </section>
    </main>
  );
}
