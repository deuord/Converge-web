import { useEffect, useRef } from 'react';
import type { ChatMessage } from '../hooks/useChatStream';
import type { ResumeRequest, SessionFile } from '../api/types';
import { groupTurns } from '../lib/turns';
import styles from '../styles/app.module.css';
import { TurnBlock } from './TurnBlock';

interface Props {
  messages: ChatMessage[];
  onRetry: () => void;
  onRespond: (req: Omit<ResumeRequest, 'session_id' | 'model'>) => void;
  busy: boolean;
  /** 当前会话 id:工具卡上的生成文件下载链接要用 */
  sessionId?: string | null;
  /** 当前会话文件:回答里的文件名可点,打开「我的文件」定位 */
  files?: SessionFile[];
  onOpenFile?: (path: string) => void;
}

export function ChatStream({
  messages,
  onRetry,
  onRespond,
  busy,
  sessionId,
  files,
  onOpenFile,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // 每次消息变化重新分组即可(开销极小),组内状态由 TurnBlock 自己维护
  const turns = groupTurns(messages);

  // 新内容到达时滚到底部
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <div className={styles.chatScroll} ref={scrollRef}>
      <div className={styles.chatInner}>
        {messages.length === 0 && (
          <div className={styles.empty}>
            <p>输入一句话开始对话,回复会实时流式输出。</p>
          </div>
        )}
        {turns.map((turn) => (
          <TurnBlock
            key={turn.key}
            turn={turn}
            onRetry={onRetry}
            onRespond={onRespond}
            busy={busy}
            sessionId={sessionId}
            files={files}
            onOpenFile={onOpenFile}
          />
        ))}
      </div>
    </div>
  );
}
