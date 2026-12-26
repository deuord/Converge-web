import { useState } from 'react';
import { fileDownloadUrl } from '../api/client';
import type { ChatMessage } from '../hooks/useChatStream';
import { baseName, generatedFilePath } from '../lib/files';
import styles from '../styles/app.module.css';
import { DiffModal } from './DiffModal';

interface Props {
  message: ChatMessage;
  /** 当前会话 id:有它才能给刚生成的文件拼下载链接 */
  sessionId?: string | null;
}

/** 工具名 → 中文动作 + 标记,让折叠条一眼看出 AI 在做什么 */
export function toolMeta(name: string): { label: string; mark: string; kind: string } {
  switch (name) {
    case 'read_file': return { label: '读取', mark: 'R', kind: 'read' };
    case 'write_file': return { label: '写入', mark: 'W', kind: 'write' };
    case 'edit_file': return { label: '编辑', mark: 'E', kind: 'write' };
    case 'list_dir': return { label: '查看目录', mark: 'D', kind: 'read' };
    case 'list_recent_files': return { label: '最近访问', mark: 'L', kind: 'read' };
    case 'run_command': return { label: '执行命令', mark: '$', kind: 'cmd' };
    case 'ask_user': return { label: '向你提问', mark: '?', kind: 'ask' };
    case 'plan': return { label: '执行计划', mark: 'P', kind: 'plan' };
    case 'read_csv': return { label: '查看表格', mark: 'C', kind: 'read' };
    case 'summary_csv': return { label: '统计表格', mark: 'Σ', kind: 'read' };
    case 'read_excel': return { label: '读取表格', mark: 'X', kind: 'read' };
    case 'write_excel': return { label: '导出表格', mark: 'X', kind: 'write' };
    case 'read_docx': return { label: '读取文档', mark: 'W', kind: 'read' };
    case 'write_docx': return { label: '生成文档', mark: 'W', kind: 'write' };
    case 'md_to_html': return { label: '转换文档', mark: 'H', kind: 'write' };
    case 'move_file': return { label: '整理文件', mark: 'M', kind: 'write' };
    case 'make_dir': return { label: '新建目录', mark: '+', kind: 'write' };
    case '工具结果': return { label: '工具结果', mark: '✓', kind: 'result' };
    default: return { label: name, mark: '•', kind: 'other' };
  }
}

/** 折叠条上那一行摘要:挑最有辨识度的字段(路径/命令/问题) */
export function argSummary(name: string, args?: Record<string, unknown>): string {
  if (!args) return '';
  if (name === 'run_command') return String(args.cmd ?? '');
  if (name === 'read_file' || name === 'write_file' || name === 'edit_file' || name === 'list_dir') {
    return String(args.path ?? '');
  }
  if (name === 'ask_user') return String(args.question ?? '');
  if (name === 'plan' && Array.isArray(args.steps)) {
    const steps = args.steps as string[];
    return steps.length + ' 步: ' + steps.slice(0, 2).join(' → ') + (steps.length > 2 ? ' …' : '');
  }
  if (name === 'summary_csv') return String(args.group_by_col ?? '') + ' / ' + String(args.agg_func ?? '');
  if (name === 'move_file' && Array.isArray(args.paths)) return (args.paths as string[]).length + ' 个文件';
  if (name === 'read_csv' || name === 'read_excel' || name === 'read_docx' || name === 'write_excel' || name === 'write_docx' || name === 'md_to_html') {
    return String(args.path ?? '');
  }
  const keys = Object.keys(args);
  return keys.length ? `${keys[0]}=${String(args[keys[0]])}` : '';
}

/**
 * 工具步骤 = 可折叠条(业界 disclosure 模式):
 * 默认只占一行摘要,点击展开看参数与结果。不抢占对话流空间。
 */
export function ToolStepCard({ message, sessionId }: Props) {
  const meta = toolMeta(message.toolName ?? '工具');
  const summary = argSummary(message.toolName ?? '', message.toolArgs);
  const result = message.content?.trim();
  const hasArgs = !!message.toolArgs && Object.keys(message.toolArgs).length > 0;
  // 写盘类工具成功后,工具卡上直接给出下载入口(arguments.path 就是工作区相对路径)
  const producedPath = generatedFilePath(message.toolName, message.toolArgs, message.content);
  const downloadHref = sessionId && producedPath ? fileDownloadUrl(sessionId, producedPath) : null;
  const [open, setOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const canShowDiff =
    !!sessionId && !!producedPath && !!message.toolCallId &&
    (message.toolName === 'write_file' || message.toolName === 'edit_file');

  return (
    <div className={`${styles.toolStep} ${styles[`toolStep_${meta.kind}`] ?? ''} ${open ? styles.toolStepOpen : ''}`}>
      <div className={styles.toolStepRow}>
        <button
          type="button"
          className={styles.toolStepToggle}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          title={open ? '收起工具详情' : '展开工具详情'}
        >
          <span className={styles.toolStepMark}>{meta.mark}</span>
          <span className={styles.toolStepLabel}>{meta.label}</span>
          {summary && <><span className={styles.toolStepSep} aria-hidden /> <code className={styles.toolStepSummary}>{summary}</code></>}
          <span className={`${styles.toolStepChevron} ${open ? styles.toolStepChevronOpen : ''}`}>›</span>
        </button>
        {downloadHref && producedPath && (
          <a
            className={styles.toolStepDownload}
            href={downloadHref}
            download
            title={`下载 ${producedPath}`}
          >
            下载 {baseName(producedPath)}
          </a>
        )}
        {canShowDiff && (
          <button
            type="button"
            className={`${styles.toolStepDownload} ${styles.toolStepDiff}`}
            title={`查看 ${producedPath} 的改动`}
            onClick={() => setDiffOpen(true)}
          >
            查看改动
          </button>
        )}
      </div>
      {open && (hasArgs || result) && (
        <div className={styles.toolStepBody}>
          {hasArgs && (
            <div className={styles.toolStepParams}>
              <span className={styles.toolStepSubLabel}>参数</span>
              <pre>{JSON.stringify(message.toolArgs, null, 2)}</pre>
            </div>
          )}
          {result && (
            <div className={styles.toolStepParams}>
              <span className={styles.toolStepSubLabel}>结果</span>
              <pre className={styles.toolStepResult}>{result}</pre>
            </div>
          )}
        </div>
      )}
      {diffOpen && canShowDiff && sessionId && producedPath && message.toolCallId && (
        <DiffModal
          sessionId={sessionId}
          path={producedPath}
          toolCallId={message.toolCallId}
          onClose={() => setDiffOpen(false)}
        />
      )}
    </div>
  );
}
