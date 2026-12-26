import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { fetchFileDiff, fileDownloadUrl } from '../api/client';
import type { FileDiff } from '../api/types';
import styles from '../styles/app.module.css';
import { CloseIcon } from './icons';

interface Props {
  sessionId: string;
  path: string;
  /** 工具卡传模型给的 tool_call id,精确取这一次调用的 diff;文件面板不传,取最新 */
  toolCallId?: string;
  onClose: () => void;
}

function lineClass(line: string): string {
  if (line.startsWith('+++') || line.startsWith('---')) {
    return `${styles.diffLine} ${styles.diffLineHeader}`;
  }
  if (line.startsWith('@@')) return `${styles.diffLine} ${styles.diffLineHunk}`;
  if (line.startsWith('+')) return `${styles.diffLine} ${styles.diffLineAdd}`;
  if (line.startsWith('-')) return `${styles.diffLine} ${styles.diffLineDel}`;
  return styles.diffLine;
}

/** write/edit 的 unified diff 预览弹窗(「我的文件」与工具卡共用) */
export function DiffModal({ sessionId, path, toolCallId, onClose }: Props) {
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDiff(null);
    setError(null);
    setLoading(true);
    fetchFileDiff(sessionId, path, toolCallId ? { toolCallId } : undefined)
      .then((data) => {
        if (!cancelled) setDiff(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, path, toolCallId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      className={styles.modalOverlay}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={styles.previewModal}
        role="dialog"
        aria-modal="true"
        aria-label={`查看改动 ${path}`}
      >
        <div className={styles.previewHeader}>
          <span className={styles.previewTitle} title={path}>
            改动 · {path}
          </span>
          <button
            type="button"
            className={styles.iconBtn}
            title="关闭改动预览"
            aria-label="关闭改动预览"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.previewBody}>
          {loading ? (
            <div className={styles.previewState}>正在读取改动…</div>
          ) : error ? (
            <div className={styles.previewError} role="alert">
              {error}
            </div>
          ) : diff ? (
            <>
              <div className={styles.diffStats}>
                <span className={styles.diffStatLabel}>
                  {diff.op === 'edit' ? '编辑' : diff.is_new ? '新建文件' : '写入'}
                </span>
                <span className={styles.diffStatAdd}>+{diff.additions}</span>
                <span className={styles.diffStatDel}>−{diff.deletions}</span>
                {diff.truncated && (
                  <span className={styles.diffStatNote}>改动较长，已截断显示</span>
                )}
              </div>
              {diff.diff ? (
                <pre className={styles.diffView}>
                  {diff.diff.split('\n').map((line, i) => (
                    <div key={i} className={lineClass(line)}>
                      {line || ' '}
                    </div>
                  ))}
                </pre>
              ) : (
                <div className={styles.previewState}>没有文本差异</div>
              )}
            </>
          ) : null}
        </div>
        <div className={styles.previewFooter}>
          <a
            className={styles.fileActionPrimary}
            href={fileDownloadUrl(sessionId, path)}
            download
          >
            下载原文件
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}
