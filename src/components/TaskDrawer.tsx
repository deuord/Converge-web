import { useEffect, useState } from 'react';
import type { SessionFile, TaskEvent } from '../api/types';
import styles from '../styles/app.module.css';
import { FilesPanel } from './FilesPanel';
import { CloseIcon } from './icons';

interface Props {
  open: boolean;
  width?: number;
  events: TaskEvent[];
  onToggle: () => void;
  sessionId: string | null;
  files: SessionFile[];
  filesTruncated: boolean;
  filesLoading: boolean;
  onRefreshFiles: () => void;
  /** 回答里的文件引用:切到「我的文件」并滚动高亮 */
  focusPath?: string | null;
  focusNonce?: number;
}

type DrawerTab = 'tasks' | 'files';

function taskTitle(ev: TaskEvent): string {
  if (ev.type === 'tool_call') return ev.name;
  if (ev.type === 'confirm_request') return ev.summary ? '操作确认' : '命令确认';
  if (ev.type === 'plan') return '执行计划';
  return '澄清提问';
}

function taskDetail(ev: TaskEvent): string {
  if (ev.type === 'tool_call') return ev.result || JSON.stringify(ev.args);
  if (ev.type === 'confirm_request') return ev.summary || ev.cmd;
  if (ev.type === 'plan') return ev.steps.map((s, i) => String(i + 1) + '. ' + s).join('\n');
  return ev.question;
}

/**
 * 右侧面板:「任务记录」事件流水 +「我的文件」当前会话工作区文件(可下载/预览文本)。
 * 工具的完整过程仍在对话流里,回答控件也内联在对话流;这里用于回顾和拿产物。
 */
export function TaskDrawer({
  open, width, events, onToggle, sessionId, files, filesTruncated, filesLoading, onRefreshFiles,
  focusPath, focusNonce,
}: Props) {
  const [tab, setTab] = useState<DrawerTab>('tasks');

  // 打开面板 / 切到文件页 / 切会话时拉最新列表(文件变化不只来自工具,也可能刚上传)
  useEffect(() => {
    if (open) onRefreshFiles();
  }, [open, tab, sessionId, onRefreshFiles]);

  useEffect(() => {
    if (open && focusPath) setTab('files');
  }, [open, focusPath, focusNonce]);

  if (!open) return null;

  return (
    <aside className={styles.drawerPanel} style={width ? { width } : undefined}>
      <div className={styles.drawerHeader}>
        <div className={styles.drawerTabs} role="tablist" aria-label="侧边面板">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tasks'}
            className={`${styles.drawerTab} ${tab === 'tasks' ? styles.drawerTabActive : ''}`}
            onClick={() => setTab('tasks')}
          >
            任务记录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'files'}
            className={`${styles.drawerTab} ${tab === 'files' ? styles.drawerTabActive : ''}`}
            onClick={() => setTab('files')}
          >
            我的文件
            {files.length > 0 && <span className={styles.fileCount}>{files.length}</span>}
          </button>
        </div>
        <div className={styles.drawerHeaderActions}>
          {tab === 'files' && sessionId && (
            <button
              type="button"
              className={styles.drawerRefresh}
              title="刷新文件列表"
              onClick={onRefreshFiles}
              disabled={filesLoading}
            >
              {filesLoading ? '刷新中…' : '刷新'}
            </button>
          )}
          <button type="button" className={styles.iconBtn} title="收起" onClick={onToggle}>
            <CloseIcon />
          </button>
        </div>
      </div>
      {tab === 'tasks' ? (
        <div className={styles.drawerBody}>
          {events.length === 0 ? (
            <div className={styles.drawerEmpty}>
              工具调用、命令确认、澄清提问会记录在这里。回答请直接在对话流中操作。
            </div>
          ) : (
            events.map((ev, i) => (
              <div key={`${ev.type}-${i}`} className={styles.taskCard}>
                <div className={styles.taskTitle}>{taskTitle(ev)}</div>
                <div className={styles.taskDetail}>{taskDetail(ev)}</div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className={styles.drawerBody}>
          <FilesPanel
            sessionId={sessionId}
            files={files}
            truncated={filesTruncated}
            loading={filesLoading}
            focusPath={focusPath}
            focusNonce={focusNonce}
          />
        </div>
      )}
    </aside>
  );
}
