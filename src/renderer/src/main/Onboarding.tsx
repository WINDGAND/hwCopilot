import React, { useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';

export function Onboarding({
  boot,
  onDone
}: {
  boot: BootstrapState;
  onDone: () => Promise<void>;
}): JSX.Element {
  const [step, setStep] = useState<1 | 2>(1);
  const [baseUrl, setBaseUrl] = useState(boot.config.models.baseUrl);
  const [apiKey, setApiKey] = useState('');
  const [chatModel, setChatModel] = useState(boot.config.models.chatModel);
  const [visionModel, setVisionModel] = useState(boot.config.models.visionModel);
  const [embeddingModel, setEmbeddingModel] = useState(boot.config.models.embeddingModel);
  const [embeddingDim, setEmbeddingDim] = useState(String(boot.config.models.embeddingDim));
  const [libraryName, setLibraryName] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const canSave = Boolean(baseUrl.trim() && apiKey.trim() && chatModel.trim() && visionModel.trim() && embeddingModel.trim());

  const saveApi = async (): Promise<void> => {
    setBusy(true);
    setMessage('');
    try {
      await window.api.main.saveApiKey(apiKey.trim());
      await window.api.main.saveConfig({
        ...boot.config,
        models: {
          baseUrl: baseUrl.trim(),
          chatModel: chatModel.trim(),
          visionModel: visionModel.trim(),
          embeddingModel: embeddingModel.trim(),
          embeddingDim: Number(embeddingDim)
        }
      });
      setStep(2);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const createLibrary = async (): Promise<void> => {
    if (!libraryName.trim()) return;
    try {
      await window.api.main.createLibrary(libraryName.trim());
      setLibraryName('');
      setMessage('资料库已创建');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const finish = async (): Promise<void> => {
    await onDone();
  };

  return (
    <main className="onboarding">
      <h1>开始使用</h1>
      <p className="muted">第 {step} 步 / 共 2 步</p>

      {step === 1 ? (
        <section className="card">
          <h2>模型接口</h2>
          <label>Base URL<input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} /></label>
          <label>API Key<input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="只保存在本机" /></label>
          <label>聊天模型<input value={chatModel} onChange={(event) => setChatModel(event.target.value)} placeholder="例如 gpt-4o" /></label>
          <label>视觉模型<input value={visionModel} onChange={(event) => setVisionModel(event.target.value)} placeholder="可填与聊天模型相同" /></label>
          <label>Embedding 模型<input value={embeddingModel} onChange={(event) => setEmbeddingModel(event.target.value)} placeholder="例如 text-embedding-3-small" /></label>
          <label>Embedding 维度<input value={embeddingDim} onChange={(event) => setEmbeddingDim(event.target.value)} /></label>
          <button disabled={!canSave || busy} onClick={() => void saveApi()}>
            {busy ? '保存中…' : '保存并继续'}
          </button>
          {message ? <p className="error">{message}</p> : null}
        </section>
      ) : (
        <section className="card">
          <h2>创建第一个资料库</h2>
          <p className="muted">每库最多 {50} 个 PDF；新聊天至少挂载一个资料库。</p>
          <label>资料库名称<input value={libraryName} onChange={(event) => setLibraryName(event.target.value)} placeholder="例如 高数上册" /></label>
          <div className="row">
            <button disabled={!libraryName.trim()} onClick={() => void createLibrary()}>创建</button>
            <button className="secondary" onClick={() => void finish()}>完成</button>
          </div>
          {message ? <p className="muted">{message}</p> : null}
        </section>
      )}
    </main>
  );
}
