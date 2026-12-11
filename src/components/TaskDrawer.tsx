import { useState } from 'react';
import type { ResumeRequest, TaskEvent } from '../api/types';
import type { Breakpoint } from '../hooks/useChatStream';
import styles from '../styles/app.module.css';
import { CloseIcon } from './icons';

interface Props {
  open: boolean;
  /** 面板宽度(px),由 App 的拖拽调宽逻辑控制 */
  width?: number;
  events: TaskEvent[];
  /** 当前待回答的断点;有值时显示回答控件 */
  pending: Breakpoint | null;
  /** 回答断点后发 resume 请求 */
  onRespond: (req: Omit<ResumeRequest, 'session_id' | 'model'>) => void;
  /** 是否正在流式输出(回答时禁用按钮,避免并发) */
  busy: boolean;
  onToggle: () => void;
}

function taskTitle(ev: TaskEvent): string {
  if (ev.type === 'tool_call') return ev.name;
  if (ev.type === 'confirm_request') return '命令确认';
  return '澄清提问';
}

function taskDetail(ev: TaskEvent): string {
  if (ev.type === 'tool_call') return ev.result || JSON.stringify(ev.args);
  if (ev.type === 'confirm_request') return ev.cmd;
  return ev.question;
}

/** 断点的回答控件:confirm 二态 / ask_user 三态(无超时,用户不答就一直等) */
function BreakpointControls({
  pending,
  onRespond,
  busy,
}: {
  pending: Breakpoint;
  onRespond: Props['onRespond'];
  busy: boolean;
}) {
  const [answer, setAnswer] = useState('');

  if (pending.type === 'confirm_request') {
    return (
      <div className={styles.bpControls}>
        <button
          className={styles.bpBtnPrimary}
          disabled={busy}
          onClick={() =>
            onRespond({ tool_call_id: pending.tool_call_id, kind: 'confirm', approve: true })
          }
        >
          同意执行
        </button>
        <button
          className={styles.bpBtn}
          disabled={busy}
          onClick={() =>
            onRespond({ tool_call_id: pending.tool_call_id, kind: 'confirm', approve: false })
          }
        >
          拒绝
        </button>
      </div>
    );
  }

  // ask_user:选项按钮 + 自由输入 + 跳过/取消
  return (
    <div className={styles.bpControls}>
      {pending.options && pending.options.length > 0 && (
        <div className={styles.bpOptions}>
          {pending.options.map((opt) => (
            <button
              key={opt}
              className={styles.bpOption}
              disabled={busy}
              onClick={() =>
                onRespond({
                  tool_call_id: pending.tool_call_id,
                  kind: 'ask_user',
                  status: 'answered',
                  answer: opt,
                })
              }
            >
              {opt}
            </button>
          ))}
        </div>
      )}
      <div className={styles.bpInputRow}>
        <input
          className={styles.bpInput}
          value={answer}
          disabled={busy}
          placeholder="输入回答…"
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && answer.trim()) {
              onRespond({
                tool_call_id: pending.tool_call_id,
                kind: 'ask_user',
                status: 'answered',
                answer: answer.trim(),
              });
              setAnswer('');
            }
          }}
        />
        <button
          className={styles.bpBtnPrimary}
          disabled={busy || !answer.trim()}
          onClick={() => {
            onRespond({
              tool_call_id: pending.tool_call_id,
              kind: 'ask_user',
              status: 'answered',
              answer: answer.trim(),
            });
            setAnswer('');
          }}
        >
          发送
        </button>
      </div>
      <div className={styles.bpControls}>
        <button
          className={styles.bpBtn}
          disabled={busy}
          onClick={() =>
            onRespond({ tool_call_id: pending.tool_call_id, kind: 'ask_user', status: 'declined' })
          }
        >
          跳过
        </button>
        <button
          className={styles.bpBtnDanger}
          disabled={busy}
          onClick={() =>
            onRespond({ tool_call_id: pending.tool_call_id, kind: 'ask_user', status: 'cancelled' })
          }
        >
          取消任务
        </button>
      </div>
    </div>
  );
}

export function TaskDrawer({ open, width, events, pending, onRespond, busy, onToggle }: Props) {
  // 收起时不渲染,开合由顶栏右上按钮或拖拽关闭
  if (!open) return null;

  // 待回答断点是最新一条 confirm/ask_user,在卡片里标出来。
  // 不用 findLastIndex(ES2023,本工程 target ES2020),手动倒序找。
  let lastPendingIdx = -1;
  if (pending) {
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i];
      if ((e.type === 'confirm_request' || e.type === 'ask_user') && e.tool_call_id === pending.tool_call_id) {
        lastPendingIdx = i;
        break;
      }
    }
  }

  return (
    <aside className={styles.drawerPanel} style={width ? { width } : undefined}>
      <div className={styles.drawerHeader}>
        <span>任务</span>
        <button className={styles.iconBtn} title="收起" onClick={onToggle}>
          <CloseIcon />
        </button>
      </div>
      <div className={styles.drawerBody}>
        {events.length === 0 && !pending ? (
          <div className={styles.drawerEmpty}>
            工具调用、命令确认、澄清提问等任务事件会展示在这里。
          </div>
        ) : (
          events.map((ev, i) => (
            <div
              key={`${ev.type}-${i}`}
              className={`${styles.taskCard} ${i === lastPendingIdx ? styles.taskCardPending : ''}`}
            >
              <div className={styles.taskTitle}>{taskTitle(ev)}</div>
              <div className={styles.taskDetail}>{taskDetail(ev)}</div>
              {i === lastPendingIdx && pending && (
                <BreakpointControls pending={pending} onRespond={onRespond} busy={busy} />
              )}
            </div>
          ))
        )}
        {/* 断点来自 SSE 事件,一定在 events 里;若因异常没渲染到,兜底显示回答控件 */}
        {pending && lastPendingIdx === -1 && (
          <div className={`${styles.taskCard} ${styles.taskCardPending}`}>
            <div className={styles.taskTitle}>{pending.type === 'confirm_request' ? '命令确认' : '澄清提问'}</div>
            <BreakpointControls pending={pending} onRespond={onRespond} busy={busy} />
          </div>
        )}
      </div>
    </aside>
  );
}
