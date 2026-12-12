import { useEffect, useRef, useState, type ReactNode } from 'react';
import styles from '../styles/app.module.css';
import type { SessionSummary } from '../api/types';
import { ChevronIcon, CloseIcon } from './icons';

// 删除按钮进入"待确认"后多久自动复位(ms):避免一直挂着确认态误删别的
export const CONFIRM_RESET_MS = 3000;

/** 双击删除的状态机(纯函数,便于单测):
 *  点的是当前待确认项 → 返回 { delete: true, confirm: null }(真删);
 *  点的是别的项/无待确认 → 返回 { delete: false, confirm: 该项 }(进入待确认);
 *  再点同一项以外的会换目标,不会误删。
 */
export function nextDeleteConfirm(
  confirmId: string | null,
  clickedId: string,
): { delete: boolean; confirm: string | null } {
  if (confirmId === clickedId) return { delete: true, confirm: null };
  return { delete: false, confirm: clickedId };
}

interface Props {
  sessions: SessionSummary[];
  sessionId: string | null;
  loading: boolean;
  /** 面板宽度(px),由 App 的拖拽调宽逻辑控制;不传走 CSS 缺省 */
  width?: number;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onNewSession: () => void;
  /** 底部插槽:放设置入口等常驻控件 */
  footer?: ReactNode;
}

/** updated_at → "MM-DD HH:mm";列表排序按更新时间降序,这里只管展示 */
function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function SessionPanel({ sessions, sessionId, loading, width, onSelect, onDelete, onNewSession, footer }: Props) {
  const [recentOpen, setRecentOpen] = useState(true);
  // 双击确认:第一次点删除按钮进入待确认态,再点一次才真删;3 秒无操作自动复位。
  // 不用 window.confirm——会话多时弹窗很烦,但也不能一击就删(防误触)。
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearConfirm = () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = null;
    setConfirmId(null);
  };
  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  const handleDeleteClick = (s: SessionSummary) => {
    const next = nextDeleteConfirm(confirmId, s.session_id);
    clearConfirm();
    if (next.delete) {
      // 第二次点击(即双击):真正删除
      onDelete(s.session_id);
      return;
    }
    // 第一次点击:进入待确认态,启动自动复位
    setConfirmId(next.confirm);
    resetTimer.current = setTimeout(() => setConfirmId(null), CONFIRM_RESET_MS);
  };

  return (
    <aside className={styles.sessionPanel} style={width ? { width } : undefined}>
      <div className={styles.brandTitle}>Converge</div>
      <button className={styles.newTaskBtn} onClick={onNewSession}>
        + 新建任务
      </button>
      <button
        className={styles.groupHeader}
        onClick={() => setRecentOpen((v) => !v)}
        title={recentOpen ? '收起列表' : '展开列表'}
      >
        <span className={`${styles.groupChevron} ${recentOpen ? '' : styles.groupChevronCollapsed}`}>
          <ChevronIcon />
        </span>
        最近
      </button>
      {recentOpen && (
        <div className={styles.sessionList}>
          {loading ? (
            <div className={styles.panelHint}>加载中...</div>
          ) : sessions.length === 0 ? (
            <div className={styles.panelHint}>还没有会话,发条消息开始吧</div>
          ) : (
            sessions.map((s) => (
              <div
                key={s.session_id}
                className={`${styles.sessionItem} ${s.session_id === sessionId ? styles.sessionItemActive : ''}`}
              >
                <button
                  className={styles.sessionItemMain}
                  onClick={() => { clearConfirm(); onSelect(s.session_id); }}
                  title={s.title ?? s.session_id}
                >
                  <span className={styles.sessionItemTitle}>{s.title ?? '新对话'}</span>
                  <span className={styles.sessionItemTime}>{formatTime(s.updated_at)}</span>
                </button>
                <button
                  className={`${styles.sessionDelete} ${confirmId === s.session_id ? styles.sessionDeleteConfirm : ''}`}
                  aria-label={
                    confirmId === s.session_id
                      ? `再次点击确认删除 ${s.title ?? s.session_id}`
                      : `删除会话 ${s.title ?? s.session_id}`
                  }
                  title={confirmId === s.session_id ? '再点一次确认删除' : '删除会话'}
                  onClick={() => handleDeleteClick(s)}
                >
                  {confirmId === s.session_id ? <span className={styles.deleteConfirmText}>删除?</span> : <CloseIcon />}
                </button>
              </div>
            ))
          )}
        </div>
      )}
      {footer && <div className={styles.sessionFooter}>{footer}</div>}
    </aside>
  );
}
