import { useEffect, useRef, useState } from 'react';
import type { ResumeRequest, SessionFile } from '../api/types';
import type { ChatMessage } from '../hooks/useChatStream';
import {
  answerText,
  isTurnStreaming,
  isTurnWaiting,
  processItems,
  processSummary,
  type ChatTurn,
} from '../lib/turns';
import styles from '../styles/app.module.css';
import { BreakpointCard } from './BreakpointCard';
import { MessageBubble } from './MessageBubble';
import { ToolStepCard } from './ToolStepCard';

interface Props {
  turn: ChatTurn;
  onRetry: () => void;
  onRespond: (req: Omit<ResumeRequest, 'session_id' | 'model'>) => void;
  busy: boolean;
  sessionId?: string | null;
  files?: SessionFile[];
  onOpenFile?: (path: string) => void;
}

/**
 * 一轮对话:用户气泡 → 可折叠过程区(思考/工具/断点)→ 正文。
 * 过程区在生成中或等待断点时展开,本轮结束后自动收起(用户手动点过就不再干预)。
 */
export function TurnBlock({ turn, onRetry, onRespond, busy, sessionId, files, onOpenFile }: Props) {
  const process = processItems(turn);
  const streaming = isTurnStreaming(turn);
  const waiting = isTurnWaiting(turn);
  const active = streaming || waiting;
  const [open, setOpen] = useState(active);
  const touched = useRef(false);

  useEffect(() => {
    if (active) setOpen(true);
    else if (!touched.current) setOpen(false);
  }, [active]);

  const answer = answerText(turn);
  const errorMsg = [...turn.items]
    .reverse()
    .find((m) => m.role === 'assistant' && m.status === 'error');
  const answerMessage: ChatMessage = {
    id: `${turn.key}-answer`,
    role: 'assistant',
    content: answer,
    status: errorMsg ? 'error' : streaming && !waiting ? 'streaming' : 'done',
    errorMessage: errorMsg?.errorMessage,
  };

  const summary = processSummary(process);
  const showAnswer = !!answer || !!errorMsg || (streaming && !waiting && process.length === 0);

  return (
    <div className={styles.turn}>
      {turn.user && <MessageBubble message={turn.user} onRetry={onRetry} />}
      {process.length > 0 && (
        <div className={styles.turnProcess}>
          <button
            type="button"
            className={styles.turnProcessHead}
            aria-expanded={open}
            onClick={() => {
              touched.current = true;
              setOpen((v) => !v);
            }}
          >
            <span className={styles.turnChevron} data-open={open ? 'true' : 'false'}>
              ›
            </span>
            <span className={styles.turnProcessTitle}>
              {active ? (waiting ? '等待你的回答…' : '正在处理…') : '已完成'}
            </span>
            <span className={styles.turnStepCount}>{process.length} 步</span>
            {summary && <span className={styles.turnProcessSummary}>{summary}</span>}
          </button>
          {open && (
            <div className={styles.turnProcessBody}>
              {process.map((m) => {
                if (m.role === 'tool') {
                  return <ToolStepCard key={m.id} message={m} sessionId={sessionId} />;
                }
                if (m.role === 'breakpoint') {
                  return (
                    <BreakpointCard key={m.id} message={m} onRespond={onRespond} busy={busy} />
                  );
                }
                return (
                  <details
                    key={`think-${m.id}`}
                    className={styles.thinkingBox}
                    open={m.status === 'streaming'}
                  >
                    <summary className={styles.thinkingSummary}>思考过程</summary>
                    <div className={styles.thinkingText}>{m.reasoning}</div>
                  </details>
                );
              })}
            </div>
          )}
        </div>
      )}
      {showAnswer && (
        <MessageBubble
          message={answerMessage}
          onRetry={onRetry}
          files={files}
          onOpenFile={onOpenFile}
        />
      )}
    </div>
  );
}
