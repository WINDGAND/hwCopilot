import React, { useEffect, useRef, useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';
import type { MessageRecord } from '../../../shared/types';
import { imageUrl } from '../imageUrl';
import { ImagePreview } from './ImagePreview';

export function Chat({
  boot,
  refresh
}: {
  boot: BootstrapState;
  refresh: () => Promise<void>;
}): JSX.Element {
  const [chatId, setChatId] = useState<string | null>(boot.activeChatId);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<string[]>(boot.libraries[0] ? [boot.libraries[0].id] : []);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(null);
  const copyTimer = useRef<number | null>(null);

  const load = async (id: string): Promise<void> => {
    await window.api.main.selectChat(id);
    setChatId(id);
    setMessages(await window.api.main.getMessages(id));
  };

  useEffect(() => {
    if (chatId) void load(chatId);
  }, [chatId]);

  useEffect(() => {
    const off = window.api.main.onMessageUpdated((payload) => {
      if (payload.chatId === chatId) void window.api.main.getMessages(payload.chatId).then(setMessages);
    });
    return off;
  }, [chatId]);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    []
  );

  const create = async (): Promise<void> => {
    setError('');
    try {
      const chat = await window.api.main.createChat(selected);
      await refresh();
      setPicking(false);
      setMessages([]);
      setChatId(chat.id);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  };

  const rename = async (id: string): Promise<void> => {
    const next = renameText.trim();
    if (!next) return;
    try {
      await window.api.main.renameChat(id, next);
      setRenamingId(null);
      await refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  };

  const remove = async (id: string): Promise<void> => {
    if (!window.confirm('删除这段聊天及其全部消息？')) return;
    try {
      await window.api.main.deleteChat(id);
      setMenuId(null);
      if (chatId === id) {
        setChatId(null);
        setMessages([]);
      }
      await refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  };

  const copy = async (id: string, text: string): Promise<void> => {
    await window.api.main.copyText(text);
    setCopiedId(id);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedId(null), 1600);
  };

  const current = boot.chats.find((chat) => chat.id === chatId);
  const title = current?.title ?? (current ? new Date(current.createdAt).toLocaleString() : '当前聊天');

  const term = query.trim().toLowerCase();
  const chats = term
    ? boot.chats.filter((chat) =>
        (chat.title ?? new Date(chat.createdAt).toLocaleString()).toLowerCase().includes(term)
      )
    : boot.chats;

  return (
    <div className="chat-page">
      <aside className="chat-list">
        <div className="chat-list-head">
          <span className="eyebrow">最近对话</span>
          <button type="button" className="chat-new" onClick={() => setPicking(true)}>
            <span className="plus">+</span>
            新建
          </button>
        </div>
        <label className="chat-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m15.5 15.5 4 4" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setQuery('');
            }}
            placeholder="搜索对话标题"
            aria-label="搜索对话标题"
          />
        </label>
        {chats.map((chat) => {
          const label = chat.title ?? new Date(chat.createdAt).toLocaleString();
          return (
            <div key={chat.id} className={`chat-row ${chatId === chat.id ? 'active' : ''}`}>
              {renamingId === chat.id ? (
                <form
                  className="chat-rename"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void rename(chat.id);
                  }}
                >
                  <input
                    autoFocus
                    value={renameText}
                    onChange={(event) => setRenameText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setRenamingId(null);
                    }}
                  />
                  <button type="submit">保存</button>
                  <button type="button" className="link" onClick={() => setRenamingId(null)}>
                    取消
                  </button>
                </form>
              ) : (
                <>
                  <button type="button" className="chat-item" onClick={() => setChatId(chat.id)} title={label}>
                    {label}
                  </button>
                  <button
                    type="button"
                    className="chat-more"
                    aria-label="聊天操作"
                    onClick={() => setMenuId(menuId === chat.id ? null : chat.id)}
                  >
                    ⋯
                  </button>
                  {menuId === chat.id ? (
                    <div className="chat-menu">
                      <button
                        type="button"
                        onClick={() => {
                          setRenameText(label);
                          setRenamingId(chat.id);
                          setMenuId(null);
                        }}
                      >
                        重命名
                      </button>
                      <button type="button" className="danger" onClick={() => void remove(chat.id)}>
                        删除
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          );
        })}
        {boot.chats.length === 0 ? (
          <p className="muted" style={{ padding: '4px 10px' }}>
            还没有聊天。
          </p>
        ) : chats.length === 0 ? (
          <p className="muted" style={{ padding: '4px 10px' }}>
            没有匹配的对话。
          </p>
        ) : null}
      </aside>

      <section className="chat-detail">
        {chatId ? (
          <div className="chat-inner">
            <header className="chat-header">
              <h2 className="chat-title">{title}</h2>
              <span className="chat-hint">
                <kbd>{boot.config.hotkeys.capture}</kbd>
                截图提问
              </span>
            </header>

            {messages.length === 0 ? (
              <div className="empty-state" style={{ minHeight: 360 }}>
                <span className="eyebrow">Empty</span>
                <h2 className="empty-title">这一段对话还没有消息。</h2>
                <p className="empty-hint">
                  按 <kbd>{boot.config.hotkeys.capture}</kbd> 框选屏幕上的题目，答案会先写进剪贴板。
                </p>
              </div>
            ) : (
              <div className="messages">
                {messages.map((message) =>
                  message.role === 'user' ? (
                    <article key={message.id} className="message user">
                      <span className="message-role">你</span>
                      {message.imagePath ? (
                        <button
                          type="button"
                          className="message-image-button"
                          title="点击放大预览"
                          aria-label="放大查看题目截图"
                          onClick={() =>
                            setPreview({ src: imageUrl(message.imagePath as string), alt: '题目截图' })
                          }
                        >
                          <img className="message-image" src={imageUrl(message.imagePath)} alt="截图" />
                          <span className="message-image-zoom" aria-hidden="true">
                            放大
                          </span>
                        </button>
                      ) : null}
                      {message.text ? <p className="user-text">{message.text}</p> : null}
                    </article>
                  ) : (
                    <article key={message.id} className="message assistant">
                      <span className="message-role">回答</span>
                      <pre className="answer">{message.answer ?? '（无答案）'}</pre>
                      {message.analysis ? <p className="analysis">{message.analysis}</p> : null}
                      {message.citations && message.citations.length > 0 ? (
                        <div className="citations">
                          {message.citations
                            .filter((citation) => citation.valid)
                            .map((citation, index) => (
                              <span key={index} className="citation">
                                {citation.libraryName ? `${citation.libraryName}/` : ''}
                                {citation.fileName} 第 {citation.pages.join(', ')} 页
                              </span>
                            ))}
                        </div>
                      ) : null}
                      <div className="row">
                        <button
                          type="button"
                          className="link"
                          onClick={() => message.answer && void copy(message.id, message.answer)}
                        >
                          {copiedId === message.id ? '已复制' : '复制答案'}
                        </button>
                        <span className="muted">{message.status === 'ok' ? '' : message.status}</span>
                      </div>
                    </article>
                  )
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="empty-state">
            <span className="eyebrow">Ready</span>
            <h2 className="empty-title">把问题框进来。</h2>
            <p className="empty-hint">
              先新建一段对话并挂载资料库，之后按 <kbd>{boot.config.hotkeys.capture}</kbd> 截取屏幕区域即可提问。
            </p>
            <div className="empty-keys">
              <kbd>{boot.config.hotkeys.capture}</kbd>
              <span>框选截图</span>
              <kbd>{boot.config.hotkeys.input}</kbd>
              <span>打开输入栏</span>
              <kbd>{boot.config.hotkeys.panel}</kbd>
              <span>答案卡片</span>
            </div>
          </div>
        )}

        {picking ? (
          <div
            className="dialog-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setPicking(false);
            }}
          >
            <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="new-chat-title">
              <span className="eyebrow">New chat</span>
              <h2 id="new-chat-title">新建聊天</h2>
              <p className="muted">至少选择一个资料库，可多选。</p>
              <div className="checks">
                {boot.libraries.map((library) => (
                  <label key={library.id} className="check">
                    <input
                      type="checkbox"
                      checked={selected.includes(library.id)}
                      onChange={(event) =>
                        setSelected((prev) =>
                          event.target.checked ? [...prev, library.id] : prev.filter((id) => id !== library.id)
                        )
                      }
                    />
                    {library.name}
                  </label>
                ))}
                {boot.libraries.length === 0 ? (
                  <p className="error">还没有资料库，请先到资料库页创建并导入 PDF。</p>
                ) : null}
              </div>
              <div className="row">
                <button type="button" disabled={selected.length === 0} onClick={() => void create()}>
                  开始
                </button>
                <button type="button" className="secondary" onClick={() => setPicking(false)}>
                  取消
                </button>
              </div>
              {error ? <p className="error">{error}</p> : null}
            </div>
          </div>
        ) : null}
      </section>

      {preview ? <ImagePreview src={preview.src} alt={preview.alt} onClose={() => setPreview(null)} /> : null}
    </div>
  );
}
