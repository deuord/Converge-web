import { useRef, useState, type KeyboardEvent } from 'react';
import type { PermissionMode, SessionUsage } from '../api/types';
import styles from '../styles/app.module.css';
import { SendIcon, StopIcon } from './icons';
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
}

export function Composer({
  onSend, disabled, models, model, onModelChange, usage, permission, onPermissionChange,
  streaming, onStop,
}: Props) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const submit = () => {
    const content = value.trim();
    if (!content || disabled) return;
    onSend(content);
    setValue('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter 发送;Shift+Enter 换行;中文输入法组合中不触发
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className={styles.composer}>
      <div className={styles.composerInner} data-composer-card data-typing={value.trim() ? 'true' : undefined}>
        {/* deepclear 风格:打字时底部点阵带 + 点阵字,从中间向两侧展开 */}
        <span className={styles.composerDotBand} aria-hidden="true" />
        <span className={styles.composerDotWord} data-word="HIGH" aria-hidden="true" />
        <textarea
          ref={textareaRef}
          className={styles.textarea}
          rows={2}
          placeholder="输入消息,Enter 发送,Shift+Enter 换行"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className={styles.composerBar}>
          <PermissionSelect
            value={permission}
            onChange={onPermissionChange}
            disabled={disabled}
          />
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
            <button className={styles.sendBtn} title="发送" disabled={disabled} onClick={submit}>
              <SendIcon />
            </button>
          )}
        </div>
      </div>
      <UsageBar usage={usage} />
    </div>
  );
}
