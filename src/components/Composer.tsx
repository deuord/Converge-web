import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { PermissionMode, SessionFile, SessionUsage } from '../api/types';
import { formatBytes } from '../lib/files';
import styles from '../styles/app.module.css';
import { CloseIcon, FileIcon, PaperclipIcon, PlusIcon, SendIcon, StopIcon } from './icons';
import { ModelSelect } from './ModelSelect';
import { PermissionSelect } from './PermissionSelect';
import { UsageBar } from './UsageBar';

interface Props {
  onSend: (content: string) => void;
  disabled: boolean;
  models: string[];
  model: string;
  onModelChange: (m: string) => void;
  /** 本会话累计用量;null = 还没聊过,状态条不占位 */
  usage: SessionUsage | null;
  /** 权限档位:决定 agent 能读写哪里、命令要不要弹确认 */
  permission: PermissionMode;
  onPermissionChange: (mode: PermissionMode) => void;
  /** 正在生成:发送键变成停止键(不提供取消就只能关页面) */
  streaming: boolean;
  onStop: () => void;
  /** 已上传、随下一条消息告知模型的文件(附件 chip) */
  attachments?: SessionFile[];
  onUploadFiles?: (files: File[]) => void;
  onRemoveAttachment?: (path: string) => void;
  uploading?: boolean;
  uploadError?: string | null;
}

export function Composer({
  onSend, disabled, models, model, onModelChange, usage, permission, onPermissionChange,
  streaming, onStop, attachments = [], onUploadFiles, onRemoveAttachment,
  uploading = false, uploadError = null,
}: Props) {
  const [value, setValue] = useState('');
  const [dragging, setDragging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // 生成中或上传中都先别发:否则附件还没落到工作区就发出去了
  const uploadDisabled = disabled || uploading;

  // 菜单打开时,点外面或按 Esc 关掉
  useEffect(() => {
    if (!menuOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onEscape);
    };
  }, [menuOpen]);

  const submit = () => {
    const content = value.trim();
    if (!content || disabled || uploading) return;
    onSend(content);
    setValue('');
  };

  const pickFiles = (picked: FileList | null) => {
    const list = picked ? Array.from(picked) : [];
    if (list.length === 0 || uploadDisabled) return;
    onUploadFiles?.(list);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter 发送;Shift+Enter 换行;中文输入法组合中不触发
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (uploadDisabled) return;
    if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!dragging) setDragging(true);
  };

  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null;
    if (!next || !e.currentTarget.contains(next)) setDragging(false);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) e.preventDefault();
    setDragging(false);
    if (uploadDisabled) return;
    pickFiles(e.dataTransfer?.files ?? null);
  };

  return (
    <div className={styles.composer}>
      <div
        className={styles.composerInner}
        data-composer-card
        data-dragging={dragging ? 'true' : undefined}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {attachments.length > 0 && (
          <div className={styles.attachments} aria-label="待发送附件">
            {attachments.map((file) => (
              <span key={file.path} className={styles.attachmentChip} title={file.path}>
                <FileIcon />
                <span className={styles.attachmentName}>{file.path}</span>
                <span className={styles.attachmentSize}>{formatBytes(file.size)}</span>
                <button
                  type="button"
                  className={styles.attachmentRemove}
                  title={`移除附件 ${file.path}`}
                  aria-label={`移除附件 ${file.path}`}
                  disabled={disabled}
                  onClick={() => onRemoveAttachment?.(file.path)}
                >
                  <CloseIcon />
                </button>
              </span>
            ))}
          </div>
        )}
        {uploading && (
          <div className={styles.uploadStatus} role="status">正在上传…</div>
        )}
        {uploadError && (
          <div className={styles.uploadError} role="alert">{uploadError}</div>
        )}
        <textarea
          ref={textareaRef}
          className={styles.textarea}
          rows={2}
          placeholder="输入消息,Enter 发送,Shift+Enter 换行"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {dragging && (
          <div className={styles.dropHint} aria-hidden="true">松开鼠标,把文件上传到当前会话</div>
        )}
        <div className={styles.composerBar}>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className={styles.visuallyHidden}
            aria-label="选择要上传的文件"
            onChange={(e) => {
              pickFiles(e.target.files);
              e.target.value = ''; // 允许再次选择同一个文件
            }}
          />
          <div className={styles.composerTools} ref={menuRef}>
            <button
              type="button"
              className={styles.plusBtn}
              title={uploading ? '正在上传…' : '添加：上传文件'}
              aria-label="添加"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              disabled={uploadDisabled}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <PlusIcon />
            </button>
            {menuOpen && (
              <div className={styles.plusMenu} role="menu" aria-label="添加菜单">
                <button
                  type="button"
                  role="menuitem"
                  className={styles.plusMenuItem}
                  disabled={uploadDisabled}
                  onClick={() => {
                    setMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                >
                  <PaperclipIcon />
                  <span>上传文件</span>
                </button>
                <div className={styles.plusMenuHint}>也可把文件拖进输入框</div>
              </div>
            )}
            <PermissionSelect
              value={permission}
              onChange={onPermissionChange}
              disabled={disabled}
            />
          </div>
          <ModelSelect models={models} value={model} onChange={onModelChange} />
          {streaming ? (
            // 生成中:同一个位置换成停止键。点它 → abort SSE 连接,后端断流后
            // finally 会给未执行的 tool_call 补占位,历史不会半配。
            <button
              className={`${styles.sendBtn} ${styles.stopBtn}`}
              title="停止生成"
              onClick={onStop}
            >
              <StopIcon />
            </button>
          ) : (
            <button
              className={styles.sendBtn}
              title="发送"
              disabled={uploadDisabled}
              onClick={submit}
            >
              <SendIcon />
            </button>
          )}
        </div>
      </div>
      <UsageBar usage={usage} />
    </div>
  );
}
