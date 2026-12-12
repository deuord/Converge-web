import { useRef, useState, type KeyboardEvent } from 'react';
import styles from '../styles/app.module.css';
import { SendIcon } from './icons';
import { ModelSelect } from './ModelSelect';

interface Props {
  onSend: (content: string) => void;
  disabled: boolean;
  models: string[];
  model: string;
  onModelChange: (m: string) => void;
}

export function Composer({ onSend, disabled, models, model, onModelChange }: Props) {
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
          <ModelSelect models={models} value={model} onChange={onModelChange} />
          <button className={styles.sendBtn} title="发送" disabled={disabled} onClick={submit}>
            <SendIcon />
          </button>
        </div>
      </div>
    </div>
  );
}
