import { useRef, useState } from 'react';
import type { ChatMessage } from '../hooks/useChatStream';
import type { ResumeRequest } from '../api/types';
import styles from '../styles/app.module.css';

interface Props {
  message: ChatMessage;
  onRespond: (req: Omit<ResumeRequest, 'session_id' | 'model'>) => void;
  busy: boolean;
}

/**
 * 内联在对话流里的断点卡:confirm 二态 / ask_user 三态。
 * 用户不回答就一直等,系统不替用户做决定(可靠性原则)。
 */
export function BreakpointCard({ message, onRespond, busy }: Props) {
  const bp = message.breakpoint;
  const [answer, setAnswer] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  if (!bp) return null;

  // 已回答:卡片变成结果摘要,不再显示控件
  if (message.resolved) {
    return (
      <div className={styles.bpCardResolved}>
        <span className={styles.bpCardIcon}>✓</span>
        <span>{bp.type === 'confirm_request' ? '命令确认已回答' : '问题已回答'}</span>
      </div>
    );
  }

  const respond = (req: Omit<ResumeRequest, 'session_id' | 'model'>) => onRespond(req);

  if (bp.type === 'confirm_request') {
    return (
      <div className={styles.bpCard}>
        <div className={styles.bpCardHead}>
          <span className={styles.bpCardTag}>需要确认</span>
          <code className={styles.bpCardCmd}>{bp.summary || bp.cmd}</code>
        </div>
        <div className={styles.bpCardHint}>执行这个操作吗？</div>
        <div className={styles.bpActions}>
          <button
            className={styles.bpBtnPrimary}
            disabled={busy}
            onClick={() => respond({ tool_call_id: bp.tool_call_id, kind: 'confirm', approve: true })}
          >
            同意执行
          </button>
          <button
            className={styles.bpBtn}
            disabled={busy}
            onClick={() => respond({ tool_call_id: bp.tool_call_id, kind: 'confirm', approve: false })}
          >
            拒绝
          </button>
        </div>
      </div>
    );
  }

  // ask_user:选项按钮 + "其他"直接聚焦输入框 + 跳过/取消。
  // "其他"是一个选项按钮,点了就把焦点移到输入框,不会出现"点了没反应"。
  const focusInput = () => inputRef.current?.focus();
  const submitAnswer = () => {
    if (!answer.trim()) return;
    respond({
      tool_call_id: bp.tool_call_id, kind: 'ask_user',
      status: 'answered', answer: answer.trim(),
    });
    setAnswer('');
  };

  return (
    <div className={styles.bpCard}>
      <div className={styles.bpCardHead}>
        <span className={styles.bpCardTag}>需要你的回答</span>
      </div>
      <div className={styles.bpCardQuestion}>{bp.question}</div>
      <div className={styles.bpActions}>
        {bp.options?.map((opt) => (
          <button
            key={opt}
            className={styles.bpOption}
            disabled={busy}
            onClick={() => respond({
              tool_call_id: bp.tool_call_id, kind: 'ask_user',
              status: 'answered', answer: opt,
            })}
          >
            {opt}
          </button>
        ))}
        {/* "其他"与输入框在一起:点它=聚焦输入框,真正可用 */}
        <button className={styles.bpOptionOther} disabled={busy} onClick={focusInput}>
          其他…
        </button>
      </div>
      <div className={styles.bpInputRow}>
        <input
          ref={inputRef}
          className={styles.bpInput}
          value={answer}
          disabled={busy}
          placeholder="输入你的回答…"
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submitAnswer(); }}
        />
        <button className={styles.bpBtnPrimary} disabled={busy || !answer.trim()} onClick={submitAnswer}>
          发送
        </button>
      </div>
      <div className={styles.bpActionsMinor}>
        <button className={styles.bpBtnMinor} disabled={busy}
          onClick={() => respond({ tool_call_id: bp.tool_call_id, kind: 'ask_user', status: 'declined' })}>
          跳过
        </button>
        <button className={styles.bpBtnMinorDanger} disabled={busy}
          onClick={() => respond({ tool_call_id: bp.tool_call_id, kind: 'ask_user', status: 'cancelled' })}>
          取消任务
        </button>
      </div>
    </div>
  );
}
