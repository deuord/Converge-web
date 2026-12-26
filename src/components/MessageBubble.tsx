import hljs from 'highlight.js/lib/common';
import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import type { SessionFile } from '../api/types';
import type { ChatMessage } from '../hooks/useChatStream';
import { matchSessionFile } from '../lib/files';
import styles from '../styles/app.module.css';

interface Props {
  message: ChatMessage;
  onRetry: () => void;
  /** 当前会话文件:回答里提到真实文件时,点它可跳到「我的文件」并定位 */
  files?: SessionFile[];
  onOpenFile?: (path: string) => void;
}

function decodeHref(href: string): string {
  try {
    return decodeURIComponent(href);
  } catch {
    return href;
  }
}

// 自定义 code 渲染:有 language-xxx 时用 highlight.js 高亮;
// 无语言的 inline code 若正好是当前会话的真实文件,变成可点击的文件引用。
function Code({
  className,
  children,
  files,
  onOpenFile,
}: {
  className?: string;
  children?: ReactNode;
  files?: SessionFile[];
  onOpenFile?: (path: string) => void;
}) {
  const text = String(children ?? '');
  const lang = /language-(\w+)/.exec(className || '')?.[1];
  if (!lang || !hljs.getLanguage(lang)) {
    const target = files && onOpenFile ? matchSessionFile(text, files) : null;
    if (target && onOpenFile) {
      return (
        <button
          type="button"
          className={styles.fileRefInline}
          title={`在「我的文件」中打开: ${target}`}
          onClick={() => onOpenFile(target)}
        >
          {children}
        </button>
      );
    }
    return <code className={className}>{children}</code>;
  }
  const html = hljs.highlight(text, { language: lang }).value;
  return <code className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function MessageBubble({ message, onRetry, files, onOpenFile }: Props) {
  if (message.role === 'user') {
    return (
      <div className={styles.rowUser}>
        <div className={styles.bubbleUser}>{message.content}</div>
      </div>
    );
  }

  const components = {
    code: (props: { className?: string; children?: ReactNode }) => (
      <Code className={props.className} files={files} onOpenFile={onOpenFile}>
        {props.children}
      </Code>
    ),
    a: ({ href, children }: { href?: string; children?: ReactNode }) => {
      const target = href && files && onOpenFile ? matchSessionFile(decodeHref(href), files) : null;
      if (target && onOpenFile) {
        return (
          <button
            type="button"
            className={styles.fileRef}
            title={`在「我的文件」中打开: ${target}`}
            onClick={() => onOpenFile(target)}
          >
            {children}
          </button>
        );
      }
      return (
        <a href={href} target="_blank" rel="noreferrer">
          {children}
        </a>
      );
    },
  };

  return (
    <div className={styles.msgAssistant}>
      <div className={styles.msgLabel}>Converge</div>
      <div className={styles.markdown}>
        {message.content ? (
          <ReactMarkdown components={components}>{message.content}</ReactMarkdown>
        ) : message.status === 'streaming' ? (
          <span className={styles.typing}>正在思考…</span>
        ) : null}
      </div>
      {message.status === 'error' && (
        <div className={styles.errorCard}>
          <span>{message.errorMessage || '出错了'}</span>
          <button className={styles.retryBtn} onClick={onRetry}>
            重发
          </button>
        </div>
      )}
    </div>
  );
}
