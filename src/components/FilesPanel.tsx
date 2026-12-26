import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fetchFilePreview, fileDownloadUrl, isPreviewablePath } from '../api/client';
import type { FilePreview, SessionFile } from '../api/types';
import { formatBytes } from '../lib/files';
import styles from '../styles/app.module.css';
import { DiffModal } from './DiffModal';
import { CloseIcon, FileIcon } from './icons';

interface Props {
  sessionId: string | null;
  files: SessionFile[];
  truncated: boolean;
  loading: boolean;
  /** 从对话回答里的文件引用跳过来:滚动到该文件并短暂高亮 */
  focusPath?: string | null;
  focusNonce?: number;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 右侧"我的文件":列出当前会话工作区里真实存在的文件(上传 + AI 生成)。
 * 每个可下载;md/markdown/txt/csv 可在线预览(超长由后端截断并标 truncated)。
 */
export function FilesPanel({ sessionId, files, truncated, loading, focusPath, focusNonce }: Props) {
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [flashPath, setFlashPath] = useState<string | null>(null);
  const itemRefs = useRef(new Map<string, HTMLDivElement>());
  // 每次打开/关闭预览都递增;迟到的旧响应不能覆盖当前模态框
  const previewSeq = useRef(0);

  const closePreview = useCallback(() => {
    previewSeq.current += 1;
    setPreviewPath(null);
    setPreview(null);
    setPreviewLoading(false);
    setPreviewError(null);
    setDiffPath(null);
  }, []);

  useEffect(() => {
    closePreview();
  }, [sessionId, closePreview]);

  useEffect(() => {
    if (!focusPath || !focusNonce) return;
    const el = itemRefs.current.get(focusPath);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlashPath(focusPath);
    const timer = window.setTimeout(() => setFlashPath(null), 1800);
    return () => window.clearTimeout(timer);
  }, [focusPath, focusNonce, files]);

  useEffect(() => {
    if (!previewPath) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePreview();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewPath, closePreview]);

  const openPreview = useCallback(async (path: string) => {
    if (!sessionId) return;
    setDiffPath(null);
    const seq = ++previewSeq.current;
    setPreviewPath(path);
    setPreview(null);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const data = await fetchFilePreview(sessionId, path);
      if (seq !== previewSeq.current) return;
      setPreview(data);
    } catch (err) {
      if (seq !== previewSeq.current) return;
      setPreviewError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === previewSeq.current) setPreviewLoading(false);
    }
  }, [sessionId]);

  const openDiff = useCallback((path: string) => {
    setPreviewPath(null);
    setPreview(null);
    setDiffPath(path);
  }, []);

  if (!sessionId) {
    return (
      <div className={styles.drawerEmpty}>
        还没有会话。上传文件或在对话里让 AI 生成文件后，这里会列出当前会话的全部文件。
      </div>
    );
  }

  return (
    <>
      {loading && files.length === 0 ? (
        <div className={styles.drawerEmpty}>正在加载文件列表…</div>
      ) : files.length === 0 ? (
        <div className={styles.drawerEmpty}>
          还没有文件。点输入框左下角的「+」菜单上传，或把文件拖进输入框；AI 生成的文件也会出现在这里。
        </div>
      ) : (
        <div className={styles.fileList}>
          {files.map((file) => {
            const previewable = isPreviewablePath(file.path);
            const url = fileDownloadUrl(sessionId, file.path);
            return (
              <div
                key={file.path}
                ref={(node) => {
                  if (node) itemRefs.current.set(file.path, node);
                  else itemRefs.current.delete(file.path);
                }}
                className={`${styles.fileItem} ${flashPath === file.path ? styles.fileItemFlash : ''}`}
                data-focus-highlight={flashPath === file.path ? 'true' : undefined}
              >
                <div className={styles.fileMain}>
                  <div className={styles.fileName} title={file.path}>
                    <FileIcon />
                    <span>{file.path}</span>
                  </div>
                  <div className={styles.fileMeta}>
                    {formatBytes(file.size)} · {file.source === 'uploaded' ? '上传' : 'AI 生成'}
                    {formatTime(file.modified_at) ? ` · ${formatTime(file.modified_at)}` : ''}
                  </div>
                </div>
                <div className={styles.fileActions}>
                  {file.has_diff && (
                    <button
                      type="button"
                      className={styles.fileAction}
                      title={`查看 ${file.path} 的改动`}
                      onClick={() => openDiff(file.path)}
                    >
                      查看改动
                    </button>
                  )}
                  {previewable && (
                    <button
                      type="button"
                      className={styles.fileAction}
                      title={`预览 ${file.path}`}
                      onClick={() => void openPreview(file.path)}
                    >
                      预览
                    </button>
                  )}
                  <a
                    className={styles.fileAction}
                    href={url}
                    download
                    title={`下载 ${file.path}`}
                  >
                    下载
                  </a>
                </div>
              </div>
            );
          })}
          {truncated && (
            <div className={styles.fileNote}>
              文件较多，这里只列出前 {files.length} 个。
            </div>
          )}
        </div>
      )}
      {previewPath && createPortal(
        <div
          className={styles.modalOverlay}
          onMouseDown={(e) => { if (e.target === e.currentTarget) closePreview(); }}
        >
          <div
            className={styles.previewModal}
            role="dialog"
            aria-modal="true"
            aria-label={`预览 ${previewPath}`}
          >
            <div className={styles.previewHeader}>
              <span className={styles.previewTitle} title={previewPath}>{previewPath}</span>
              <button
                type="button"
                className={styles.iconBtn}
                title="关闭预览"
                aria-label="关闭预览"
                onClick={closePreview}
              >
                <CloseIcon />
              </button>
            </div>
            <div className={styles.previewBody}>
              {previewLoading ? (
                <div className={styles.previewState}>正在读取文件内容…</div>
              ) : previewError ? (
                <div className={styles.previewError} role="alert">{previewError}</div>
              ) : preview ? (
                <>
                  <pre className={styles.previewContent}>{preview.content}</pre>
                  {preview.truncated && (
                    <div className={styles.previewNote}>文件较长，这里只显示前面一部分；完整内容请下载。</div>
                  )}
                </>
              ) : null}
            </div>
            <div className={styles.previewFooter}>
              <a
                className={styles.fileActionPrimary}
                href={fileDownloadUrl(sessionId, previewPath)}
                download
              >
                下载原文件
              </a>
            </div>
          </div>
        </div>,
        document.body,
      )}
      {diffPath && (
        <DiffModal
          key={diffPath}
          sessionId={sessionId}
          path={diffPath}
          onClose={closePreview}
        />
      )}
    </>
  );
}
