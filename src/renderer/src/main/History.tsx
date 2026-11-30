import React, { useState } from 'react';
import type { MessageRecord } from '../../../shared/types';
import { imageUrl } from '../imageUrl';

export function History(): JSX.Element {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MessageRecord[]>([]);
  const [message, setMessage] = useState('');

  const search = async (): Promise<void> => {
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setResults([]);
      setMessage('至少输入 3 个字符');
      return;
    }
    setMessage('');
    const found = await window.api.main.searchMessages(trimmed);
    setResults(found);
    if (found.length === 0) setMessage('没有找到结果');
  };

  return (
    <div className="page">
      <div className="history">
        <header className="page-head">
          <span className="eyebrow">History</span>
          <h1 className="page-title">历史</h1>
          <p className="lede">按关键词搜索过去问过的题目与答案，结果来自本地数据库。</p>
        </header>

        <div className="search-row">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void search();
            }}
            placeholder="搜索题目或答案（至少 3 个字符）"
            aria-label="搜索历史"
          />
          <button type="button" onClick={() => void search()}>
            搜索
          </button>
        </div>
        {message ? <p className="muted">{message}</p> : null}

        <div className="history-results">
          {results.map((item) => (
            <article key={item.id} className="result-item">
              <div className="result-meta">
                <span className="eyebrow">{new Date(item.createdAt).toLocaleString()}</span>
                <button
                  type="button"
                  className="link"
                  onClick={() => item.answer && void window.api.main.copyText(item.answer)}
                >
                  复制答案
                </button>
              </div>
              {item.imagePath ? (
                <img className="message-image" src={imageUrl(item.imagePath)} alt="截图" />
              ) : null}
              <pre className="answer">{item.answer ?? item.text ?? ''}</pre>
              {item.analysis ? <p className="analysis">{item.analysis}</p> : null}
            </article>
          ))}
          {results.length === 0 && !message ? (
            <p className="muted" style={{ marginTop: 22 }}>
              输入关键词后回车。
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
