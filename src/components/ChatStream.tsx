import { useEffect, useRef } from 'react';
import type { ChatMessage } from '../hooks/useChatStream';
import type { ResumeRequest } from '../api/types';
import styles from '../styles/app.module.css';
import { MessageBubble } from './MessageBubble';
import { BreakpointCard } from './BreakpointCard';
import { ToolStepCard } from './ToolStepCard';
import { DotField } from './DotField';
import { MascotCanvas } from './MascotCanvas';

interface Props {
  messages: ChatMessage[];
  onRetry: () => void;
  onRespond: (req: Omit<ResumeRequest, 'session_id' | 'model'>) => void;
  busy: boolean;
}

export function ChatStream({ messages, onRetry, onRespond, busy }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // 新内容到达时滚到底部
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <div className={styles.chatScroll} ref={scrollRef}>
      {/* 空态点阵场铺满整个对话区,不受 chatInner 宽度限制(避免矩形边界) */}
      {messages.length === 0 && (
        <DotField pitch={13} radius={0.95} alpha={0.14} breathe ripple className={styles.emptyDotField} />
      )}
      <div className={styles.chatInner}>
        {messages.length === 0 && (
          <div className={styles.empty}>
            <MascotCanvas />
            <div className={styles.emptyContent}>
              <p>输入一句话开始对话,回复会实时流式输出。</p>
            </div>
          </div>
        )}
        {messages.map((m) => {
          if (m.role === 'tool') return <ToolStepCard key={m.id} message={m} />;
          if (m.role === 'breakpoint') {
            return <BreakpointCard key={m.id} message={m} onRespond={onRespond} busy={busy} />;
          }
          return <MessageBubble key={m.id} message={m} onRetry={onRetry} />;
        })}
      </div>
    </div>
  );
}
