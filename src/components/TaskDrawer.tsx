import type { TaskEvent } from '../api/types';
import styles from '../styles/app.module.css';
import { CloseIcon } from './icons';

interface Props {
  open: boolean;
  width?: number;
  events: TaskEvent[];
  onToggle: () => void;
}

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
 * 右侧任务面板:现在只做"事件流水记录"——工具的完整过程与结果都在对话流里,
 * 回答控件也已内联到对话,这里留作回顾用了哪些工具、确认过哪些命令。
 */
export function TaskDrawer({ open, width, events, onToggle }: Props) {
  if (!open) return null;

  return (
    <aside className={styles.drawerPanel} style={width ? { width } : undefined}>
      <div className={styles.drawerHeader}>
        <span>任务记录</span>
        <button className={styles.iconBtn} title="收起" onClick={onToggle}>
          <CloseIcon />
        </button>
      </div>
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
    </aside>
  );
}
