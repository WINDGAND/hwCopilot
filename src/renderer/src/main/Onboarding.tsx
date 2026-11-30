import React, { useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';

function BrandMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <path d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4M18.7 5.3 5.3 18.7" />
    </svg>
  );
}

export function Onboarding({
  boot,
  refresh,
  onDone
}: {
  boot: BootstrapState;
  refresh: () => Promise<void>;
  onDone: () => Promise<void>;
}): JSX.Element {
  const [baseUrl, setBaseUrl] = useState(boot.config.models.baseUrl);
  const [apiKey, setApiKey] = useState('');
  const [chatModel, setChatModel] = useState(boot.config.models.chatModel);
  const [visionModel, setVisionModel] = useState(boot.config.models.visionModel);
  const [embeddingModel, setEmbeddingModel] = useState(boot.config.models.embeddingModel);
  const [embeddingDim, setEmbeddingDim] = useState(String(boot.config.models.embeddingDim));
  const [libraryName, setLibraryName] = useState('');
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState<'info' | 'error'>('info');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  const hasKey = Boolean(apiKey.trim() || boot.hasApiKey);
  const canSave = Boolean(
    baseUrl.trim() && chatModel.trim() && visionModel.trim() && embeddingModel.trim() && hasKey
  );

  const note = (text: string, kind: 'info' | 'error' = 'info'): void => {
    setMessage(text);
    setMessageKind(kind);
  };

  const save = async (): Promise<boolean> => {
    if (!canSave) return false;
    if (apiKey.trim()) await window.api.main.saveApiKey(apiKey.trim());
    await window.api.main.saveConfig({
      ...boot.config,
      models: {
        baseUrl: baseUrl.trim(),
        chatModel: chatModel.trim(),
        visionModel: visionModel.trim(),
        embeddingModel: embeddingModel.trim(),
        embeddingDim: Number(embeddingDim) || boot.config.models.embeddingDim
      }
    });
    return true;
  };

  const testEmbedding = async (): Promise<void> => {
    setTesting(true);
    setMessage('');
    try {
      const result = await window.api.main.probeEmbedding({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        model: embeddingModel.trim()
      });
      if (!result.ok) {
        note(result.message, 'error');
        return;
      }
      if (result.dimension) {
        const current = Number(embeddingDim);
        setEmbeddingDim(String(result.dimension));
        note(
          current === result.dimension
            ? `连接成功，向量维度 ${result.dimension}。`
            : `连接成功，向量维度 ${result.dimension}（原填 ${current}），已自动校正。`,
          'info'
        );
      } else {
        note('连接成功。', 'info');
      }
    } catch (error) {
      note(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setTesting(false);
    }
  };

  const saveAndEnter = async (): Promise<void> => {
    setBusy(true);
    setMessage('');
    try {
      const ok = await save();
      if (!ok) {
        note('请先填写 Base URL、API Key 和模型。', 'error');
        return;
      }
      await onDone();
    } catch (error) {
      note(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const createLibrary = async (): Promise<void> => {
    if (!libraryName.trim()) return;
    try {
      await window.api.main.createLibrary(libraryName.trim());
      setLibraryName('');
      note('资料库已创建');
      await refresh();
    } catch (error) {
      note(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  return (
    <main className="onboarding">
      <section className="onboarding-hero">
        <div className="hero-brand">
          <BrandMark />
          <span className="word">hwCopilot</span>
          <span className="hero-tag">Study assistant</span>
        </div>

        <div className="hero-body">
          <span className="eyebrow">Setup</span>
          <h1 className="hero-title">
            把答案，
            <br />
            放在手边。
          </h1>
          <p className="hero-lede">
            框选屏幕上的题目，答案会先写进剪贴板，解析与出处随后出现在浮层里。资料只留在本机。
          </p>
          <ol className="setup-steps">
            <li>
              <span className="step-num">01</span>
              <span>填入兼容 OpenAI 的接口地址、Key 与模型。</span>
            </li>
            <li>
              <span className="step-num">02</span>
              <span>建议先测试 embedding 连接，维度会自动校正。</span>
            </li>
            <li>
              <span className="step-num">03</span>
              <span>建一个资料库，导入 PDF 后即可按 Alt+Q 提问。</span>
            </li>
          </ol>
        </div>

        <p className="hero-foot">Local storage · Key encrypted on device</p>
      </section>

      <section className="onboarding-form">
        <div className="form-inner">
          <div className="form-section">
            <span className="eyebrow">Model interface</span>
            <h2>模型接口</h2>
            <p className="muted form-sub">兼容 OpenAI 协议，Base URL 填到 /v1 为止。</p>

            <label>
              Base URL
              <input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" />
            </label>
            <label>
              API Key
              <input
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={boot.hasApiKey ? '已保存，留空不修改' : '只保存在本机'}
              />
            </label>

            <div className="field-pair">
              <label>
                聊天模型
                <input value={chatModel} onChange={(event) => setChatModel(event.target.value)} placeholder="例如 gpt-4o" />
              </label>
              <label>
                视觉模型
                <input value={visionModel} onChange={(event) => setVisionModel(event.target.value)} placeholder="可填与聊天模型相同" />
              </label>
            </div>

            <div className="field-pair">
              <label>
                Embedding 模型
                <input
                  value={embeddingModel}
                  onChange={(event) => setEmbeddingModel(event.target.value)}
                  placeholder="例如 text-embedding-3-small"
                />
              </label>
              <label>
                Embedding 维度
                <input value={embeddingDim} onChange={(event) => setEmbeddingDim(event.target.value)} placeholder="1536" />
              </label>
            </div>

            <div className="form-actions">
              <button type="button" className="secondary" disabled={!canSave || testing} onClick={() => void testEmbedding()}>
                {testing ? '测试中…' : '测试连接'}
              </button>
            </div>
            <p className="form-note">测试会真实调用一次 embedding 接口，并把返回维度写回上方。</p>
          </div>

          <div className="form-section">
            <span className="eyebrow">First library</span>
            <h2>第一个资料库</h2>
            <p className="muted form-sub">每库最多 50 个 PDF；新建聊天时至少挂载一个资料库。</p>
            <div className="row">
              <label className="grow" style={{ marginBottom: 0 }}>
                资料库名称
                <input
                  value={libraryName}
                  onChange={(event) => setLibraryName(event.target.value)}
                  placeholder="例如 高数上册"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void createLibrary();
                  }}
                />
              </label>
              <button type="button" className="secondary" disabled={!libraryName.trim()} onClick={() => void createLibrary()}>
                创建
              </button>
            </div>
            {boot.libraries.length > 0 ? (
              <ul className="lib-list">
                {boot.libraries.map((library) => (
                  <li key={library.id}>
                    <span>{library.name}</span>
                    <span className="muted">{(boot.documentsByLibrary[library.id] ?? []).length}/50</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="form-actions">
            <button type="button" disabled={!canSave || busy} onClick={() => void saveAndEnter()}>
              {busy ? '保存中…' : '保存并进入'}
            </button>
            <span className="muted">进入后随时可在「设置」里修改。</span>
          </div>
          {message ? <p className={`form-message ${messageKind === 'error' ? 'error' : 'muted'}`}>{message}</p> : null}
        </div>
      </section>
    </main>
  );
}
