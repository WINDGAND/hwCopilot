import React, { useEffect, useState } from 'react';
import type { BootstrapState } from '../../../shared/ipc';
import type { MessageRecord } from '../../../shared/types';

function imageUrl(path: string): string {
  return `app-image:///${encodeURI(path.replace(/\\/g, '/')).replace(/#/g, '%23')}`;
}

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

  return (
    <div className="chat-page">
      <aside className="chat-list">
        <button onClick={() => setPicking(true)}>新建聊天</button>
        {boot.chats.map((chat) => (
          <button
            key={chat.id}
            className={`chat-item ${chatId === chat.id ? 'active' : ''}`}
            onClick={() => setChatId(chat.id)}
          >
            {chat.title ?? new Date(chat.createdAt).toLocaleString()}
          </button>
        ))}
        {boot.chats.length === 0 ? <p className="muted">还没有聊天。</p> : null}
      </aside>

      <section className="chat-detail">
        {picking ? (
          <div className="card">
            <h2>新建聊天</h2>
            <p className="muted">至少选择一个资料库，可多选。</p>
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
            {boot.libraries.length === 0 ? <p className="error">还没有资料库，请先到资料库页创建并导入 PDF。</p> : null}
            <div className="row">
              <button disabled={selected.length === 0} onClick={() => void create()}>开始</button>
              <button className="secondary" onClick={() => setPicking(false)}>取消</button>
            </div>
            {error ? <p className="error">{error}</p> : null}
          </div>
        ) : chatId ? (
          <>
            <header className="row space">
              <h2>{boot.chats.find((chat) => chat.id === chatId)?.title ?? '当前聊天'}</h2>
              <span className="muted">用 {boot.config.hotkeys.capture} 截图提问</span>
            </header>
            <div className="messages">
              {messages.map((message) =>
                message.role === 'user' ? (
                  <article key={message.id} className="message user">
                    {message.imagePath ? <img className="message-image" src={imageUrl(message.imagePath)} alt="截图" /> : null}
                    {message.text ? <p>{message.text}</p> : null}
                  </article>
                ) : (
                  <article key={message.id} className="message assistant">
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
                        className="link"
                        onClick={() => message.answer && void window.api.main.copyText(message.answer)}
                      >
                        复制答案
                      </button>
                      <span className="muted">{message.status === 'ok' ? '' : message.status}</span>
                    </div>
                  </article>
                )
              )}
              {messages.length === 0 ? <p className="muted">这个聊天还没有消息。</p> : null}
            </div>
          </>
        ) : (
          <p className="muted">选择左侧聊天，或点击「新建聊天」。</p>
        )}
      </section>
    </div>
  );
}
