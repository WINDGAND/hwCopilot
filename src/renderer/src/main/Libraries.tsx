import React, { useEffect, useState } from 'react';
import type { BootstrapState, ProgressEvent } from '../../../shared/ipc';

const STATUS: Record<string, string> = {
  pending: '待处理',
  processing: '处理中',
  ready: '就绪',
  failed: '失败'
};

const STAGE: Record<string, string> = {
  parse: '解析',
  ocr: '识别',
  chunk: '切分',
  embed: '向量化'
};

export function Libraries({
  boot,
  refresh
}: {
  boot: BootstrapState;
  refresh: () => Promise<void>;
}): JSX.Element {
  const [selected, setSelected] = useState<string | null>(boot.libraries[0]?.id ?? null);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [progress, setProgress] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');

  useEffect(() => {
    const off = window.api.main.onProgress((event: ProgressEvent) => {
      setProgress((prev) => ({
        ...prev,
        [event.documentId]: `${STAGE[event.stage] ?? event.stage} ${event.done}/${event.total}`
      }));
    });
    return off;
  }, []);

  const current = boot.libraries.find((library) => library.id === selected) ?? boot.libraries[0];
  const documents = current ? boot.documentsByLibrary[current.id] ?? [] : [];

  const run = async (action: () => Promise<unknown>): Promise<void> => {
    setMessage('');
    try {
      await action();
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="libraries">
      <aside className="library-list">
        <div className="list-head">
          <span className="eyebrow">资料库</span>
          <span className="count">{boot.libraries.length}</span>
        </div>

        <div className="row">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="新资料库名称" />
          <button
            type="button"
            className="secondary"
            disabled={!name.trim()}
            onClick={() =>
              void run(async () => {
                const library = await window.api.main.createLibrary(name.trim());
                setName('');
                setSelected(library.id);
              })
            }
          >
            新建
          </button>
        </div>

        {boot.libraries.map((library) => (
          <div key={library.id} className={`library-item ${current?.id === library.id ? 'active' : ''}`}>
            {editing === library.id ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    await window.api.main.renameLibrary(library.id, editingName);
                    setEditing(null);
                  });
                }}
              >
                <input value={editingName} onChange={(event) => setEditingName(event.target.value)} autoFocus />
                <div className="row small">
                  <button type="submit">保存</button>
                  <button type="button" className="link" onClick={() => setEditing(null)}>
                    取消
                  </button>
                </div>
              </form>
            ) : (
              <button type="button" className="library-name" onClick={() => setSelected(library.id)}>
                {library.name}
                <span className="muted">{(boot.documentsByLibrary[library.id] ?? []).length}/50</span>
              </button>
            )}
            {editing === library.id ? null : (
              <div className="row small">
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setEditing(library.id);
                    setEditingName(library.name);
                  }}
                >
                  重命名
                </button>
                <button
                  type="button"
                  className="link danger"
                  onClick={() => {
                    if (window.confirm(`删除资料库「${library.name}」及其全部索引？`)) {
                      void run(async () => {
                        await window.api.main.deleteLibrary(library.id);
                        if (selected === library.id) setSelected(null);
                      });
                    }
                  }}
                >
                  删除
                </button>
              </div>
            )}
          </div>
        ))}
      </aside>

      <section className="library-detail">
        {current ? (
          <>
            <header className="detail-head">
              <div>
                <span className="eyebrow">Library</span>
                <h2 className="detail-title">{current.name}</h2>
                <p className="muted detail-meta">{documents.length}/50 个文件</p>
              </div>
              <div className="row">
                <button
                  type="button"
                  onClick={() =>
                    void run(async () => {
                      const result = await window.api.main.importFiles(current.id);
                      setMessage(`导入 ${result.imported}，跳过 ${result.skipped}，失败 ${result.failed}`);
                    })
                  }
                >
                  导入 PDF
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    void run(async () => {
                      await window.api.main.reindexLibrary(current.id);
                      setMessage('已重新排队索引');
                    })
                  }
                >
                  重新索引
                </button>
              </div>
            </header>

            {message ? <p className="muted">{message}</p> : null}

            <table className="documents">
              <thead>
                <tr>
                  <th>文件</th>
                  <th>状态</th>
                  <th>进度</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {documents.map((document) => (
                  <tr key={document.id}>
                    <td title={document.error ?? ''}>{document.title}</td>
                    <td>
                      <span className={`status status-${document.status}`}>
                        {STATUS[document.status] ?? document.status}
                      </span>
                    </td>
                    <td>{progress[document.id] ?? document.error ?? ''}</td>
                    <td>
                      {document.status === 'failed' ? (
                        <button
                          type="button"
                          className="link"
                          onClick={() => void run(() => window.api.main.retryDocument(document.id))}
                        >
                          重试
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {documents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted">
                      还没有文件，点击「导入 PDF」。
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </>
        ) : (
          <div className="empty-state">
            <span className="eyebrow">Library</span>
            <h2 className="empty-title">先建一个资料库。</h2>
            <p className="empty-hint">在左侧输入名称即可创建，随后导入 PDF 并等待索引完成。</p>
          </div>
        )}
      </section>
    </div>
  );
}
