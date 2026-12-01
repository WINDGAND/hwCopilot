import React, { useEffect, useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';
import type { AppConfig } from '../../../shared/types';

export function Settings({
  boot,
  refresh
}: {
  boot: BootstrapState;
  refresh: () => Promise<void>;
}): JSX.Element {
  const [draft, setDraft] = useState<AppConfig>(boot.config);
  const [apiKey, setApiKey] = useState('');
  const [message, setMessage] = useState('');
  const [tests, setTests] = useState<Record<string, string>>({});

  // The input bar persists its size when the user drags its edges. Keep the
  // draft in sync so saving settings does not overwrite a newer size.
  useEffect(() => {
    setDraft((current) => ({
      ...current,
      appearance: {
        ...current.appearance,
        inputWidth: boot.config.appearance.inputWidth,
        inputHeight: boot.config.appearance.inputHeight
      }
    }));
  }, [boot.config.appearance.inputWidth, boot.config.appearance.inputHeight]);

  const save = async (): Promise<void> => {
    setMessage('');
    try {
      if (apiKey.trim()) await window.api.main.saveApiKey(apiKey.trim());
      const result = await window.api.main.saveConfig(draft);
      setApiKey('');
      setMessage(
        result.reindexed
          ? '已保存。embedding 维度变化，索引已重建并重新排队。'
          : result.failedHotkeys.length > 0
            ? `已保存，但热键注册失败：${result.failedHotkeys.join(', ')}`
            : '已保存'
      );
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const test = async (role: 'chat' | 'vision' | 'embedding'): Promise<void> => {
    if (role === 'embedding') {
      const result = await window.api.main.probeEmbedding({
        baseUrl: draft.models.baseUrl,
        apiKey: apiKey.trim(),
        model: draft.models.embeddingModel
      });
      if (result.ok && result.dimension) {
        const mismatch = result.dimension !== draft.models.embeddingDim;
        if (mismatch) {
          setDraft({ ...draft, models: { ...draft.models, embeddingDim: result.dimension } });
        }
        setTests((prev) => ({
          ...prev,
          embedding: `✓ 维度 ${result.dimension}${mismatch ? '（已校正配置，保存后生效）' : ''}`
        }));
      } else {
        setTests((prev) => ({ ...prev, embedding: `✗ ${result.message}` }));
      }
      return;
    }
    const key = role === 'chat' ? 'chatModel' : 'visionModel';
    const result = await window.api.main.testConnection({
      role,
      baseUrl: draft.models.baseUrl,
      apiKey: apiKey.trim(),
      model: draft.models[key]
    });
    setTests((prev) => ({ ...prev, [role]: `${result.ok ? '✓' : '✗'} ${result.message}` }));
  };

  return (
    <div className="page">
      <div className="settings">
        <header className="page-head">
          <span className="eyebrow">Settings</span>
          <h1 className="page-title">设置</h1>
          <p className="lede">接口、浮层外观与快捷键都只保存在本机。</p>
        </header>

        <section className="settings-section">
          <span className="eyebrow">Model interface</span>
          <h2>模型接口</h2>
          <label>
            Base URL
            <input
              value={draft.models.baseUrl}
              onChange={(event) => setDraft({ ...draft, models: { ...draft.models, baseUrl: event.target.value } })}
            />
          </label>
          <label>
            API Key
            <input
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={boot.hasApiKey ? '已保存，留空不修改' : '未保存'}
            />
          </label>
          {(['chat', 'vision', 'embedding'] as const).map((role) => {
            const key = role === 'chat' ? 'chatModel' : role === 'vision' ? 'visionModel' : 'embeddingModel';
            return (
              <div key={role} className="model-field">
                <label>
                  {role === 'chat' ? '聊天模型' : role === 'vision' ? '视觉模型' : 'Embedding 模型'}
                  <input
                    value={draft.models[key]}
                    onChange={(event) => setDraft({ ...draft, models: { ...draft.models, [key]: event.target.value } })}
                  />
                </label>
                <div className="model-actions">
                  <button type="button" className="secondary" onClick={() => void test(role)}>
                    测试
                  </button>
                  {tests[role] ? <span className="test-result">{tests[role]}</span> : null}
                </div>
              </div>
            );
          })}
          <label>
            Embedding 维度
            <input
              value={draft.models.embeddingDim}
              onChange={(event) =>
                setDraft({ ...draft, models: { ...draft.models, embeddingDim: Number(event.target.value) } })
              }
            />
          </label>
          <p className="muted">维度必须与模型实际输出一致；测试 embedding 会自动校正。</p>
        </section>

        <section className="settings-section">
          <span className="eyebrow">Generation</span>
          <h2>作答</h2>
          <label>
            回答详细度
            <select
              value={draft.generation.answerDetail}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  generation: {
                    ...draft.generation,
                    answerDetail: event.target.value as AppConfig['generation']['answerDetail']
                  }
                })
              }
            >
              <option value="standard">标准（完整步骤 + 完整解析）</option>
              <option value="concise">简洁（步骤完整，解析精简）</option>
              <option value="detailed">详尽（含拓展、替代解法与检验）</option>
            </select>
          </label>
          <p className="muted">
            无论选哪档，答案都会保留完整得分步骤；“简洁”只压缩解析，不会省掉过程。
          </p>
          <label>
            思考强度
            <select
              value={draft.generation.reasoningEffort}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  generation: {
                    ...draft.generation,
                    reasoningEffort: event.target.value as AppConfig['generation']['reasoningEffort']
                  }
                })
              }
            >
              <option value="default">跟随模型默认（不额外传参）</option>
              <option value="none">关闭思考</option>
              <option value="low">低</option>
              <option value="medium">中</option>
              <option value="high">高</option>
            </select>
          </label>
          <p className="muted">
            通过 reasoning_effort 传给接口。若服务商使用别的开关（如 DeepSeek 的 thinking、
            Qwen 的 enable_thinking），在下方自行填写；接口不识别时可能报 400，可改回“跟随模型默认”。
          </p>
          <label>
            额外请求参数（JSON）
            <textarea
              rows={3}
              value={draft.generation.extraParams}
              placeholder={'{"enable_thinking": true}'}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  generation: { ...draft.generation, extraParams: event.target.value }
                })
              }
            />
          </label>
          <p className="muted">
            会合并进 chat/completions 请求体；留空即不发送。思考过程只影响生成，不会显示在答案里。若接口默认输出上限太低、答案被截断，可在此加
            {' '}
            {'{"max_tokens": 8192}'}。
          </p>
        </section>

        <section className="settings-section">
          <span className="eyebrow">Appearance</span>
          <h2>外观</h2>
          <label>
            字色
            <select
              value={draft.appearance.textColorMode}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  appearance: {
                    ...draft.appearance,
                    textColorMode: event.target.value as AppConfig['appearance']['textColorMode']
                  }
                })
              }
            >
              <option value="auto">自动（按背景明暗）</option>
              <option value="white">强制白字</option>
              <option value="black">强制黑字</option>
            </select>
          </label>
          <label>
            底衬透明度：{Math.round(draft.appearance.backdropOpacity * 100)}%
            <input
              type="range"
              min={0}
              max={0.3}
              step={0.01}
              value={draft.appearance.backdropOpacity}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  appearance: { ...draft.appearance, backdropOpacity: Number(event.target.value) }
                })
              }
            />
          </label>
          <label>
            浮层最大宽度
            <input
              value={draft.appearance.panelMaxWidth}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  appearance: { ...draft.appearance, panelMaxWidth: Number(event.target.value) }
                })
              }
            />
          </label>
          <label>
            浮层自动隐藏
            <select
              value={draft.appearance.panelAutoHideMs ?? 0}
              onChange={(event) => {
                const ms = Number(event.target.value);
                setDraft({
                  ...draft,
                  appearance: { ...draft.appearance, panelAutoHideMs: ms > 0 ? ms : null }
                });
              }}
            >
              <option value={0}>关闭</option>
              <option value={30000}>30 秒</option>
            </select>
          </label>
        </section>

        <section className="settings-section">
          <span className="eyebrow">Hotkeys</span>
          <h2>快捷键</h2>
          <label>
            框选截图
            <input
              value={draft.hotkeys.capture}
              onChange={(event) => setDraft({ ...draft, hotkeys: { ...draft.hotkeys, capture: event.target.value } })}
            />
          </label>
          <label>
            打开输入条
            <input
              value={draft.hotkeys.input}
              onChange={(event) => setDraft({ ...draft, hotkeys: { ...draft.hotkeys, input: event.target.value } })}
            />
          </label>
          <label>
            显示 / 隐藏答案卡片
            <input
              value={draft.hotkeys.panel}
              onChange={(event) => setDraft({ ...draft, hotkeys: { ...draft.hotkeys, panel: event.target.value } })}
            />
          </label>
          <p className="muted">格式示例：Alt+Q、Ctrl+Shift+A；冲突时会提示注册失败。</p>
        </section>

        <div className="settings-actions">
          <button type="button" onClick={() => void save()}>
            保存设置
          </button>
          {message ? <span className="muted">{message}</span> : null}
        </div>
      </div>
    </div>
  );
}
