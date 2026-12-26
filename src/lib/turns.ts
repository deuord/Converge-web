// src/lib/turns.ts — 对话时间线 → 「一轮」分组与过程摘要(纯函数,供 TurnBlock 与测试用)
import type { ChatMessage } from '../hooks/useChatStream';

/** 一轮对话 = 一条 user 消息 + 其后所有过程(思考/工具/断点)与 assistant 正文。
 *  历史不完整时可能出现没有 user 的开头残片,也会单独成轮(user=null)。 */
export interface ChatTurn {
  key: string;
  user: ChatMessage | null;
  /** 该轮里 user 之后的消息(assistant/tool/breakpoint) */
  items: ChatMessage[];
}

export function groupTurns(messages: ChatMessage[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  let cur: ChatTurn | null = null;
  for (const m of messages) {
    if (m.role === 'user') {
      cur = { key: `turn-${m.id}`, user: m, items: [] };
      turns.push(cur);
      continue;
    }
    if (!cur) {
      cur = { key: `turn-${m.id}`, user: null, items: [] };
      turns.push(cur);
    }
    cur.items.push(m);
  }
  return turns;
}

/**
 * 「过程」只放思考、工具调用与断点,不包含正文。
 * 有 reasoning 的 assistant 消息本身留在 items 里(正文照常渲染),这里只引用它来展示思考。
 */
export function processItems(turn: ChatTurn): ChatMessage[] {
  return turn.items.filter(
    (m) => m.role === 'tool'
      || m.role === 'breakpoint'
      || (m.role === 'assistant' && !!m.reasoning?.trim()),
  );
}

/** 该轮的正文:同一轮里多个 assistant 消息的 content 拼起来(存库时按 step 分多条) */
export function answerText(turn: ChatTurn): string {
  return turn.items
    .filter((m) => m.role === 'assistant')
    .map((m) => m.content.trim())
    .filter(Boolean)
    .join('\n\n');
}

/** 该轮是否还在流式生成(有新内容在来) */
export function isTurnStreaming(turn: ChatTurn): boolean {
  return turn.items.some((m) => m.status === 'streaming');
}

/** 该轮是否有未回答的断点(人工确认/提问)。等用户时不能显示「已完成」。 */
export function isTurnWaiting(turn: ChatTurn): boolean {
  return turn.items.some((m) => m.role === 'breakpoint' && !m.resolved);
}

const TOOL_LABELS: Record<string, string> = {
  run_command: '执行了命令',
  write_file: '修改了文件',
  edit_file: '修改了文件',
  write_docx: '修改了文件',
  write_excel: '修改了文件',
  md_to_html: '修改了文件',
  read_file: '读取了文件',
  read_docx: '读取了文件',
  read_csv: '读取了文件',
  read_excel: '读取了文件',
  list_dir: '查看了目录',
  list_recent_files: '查看了目录',
  plan: '制定了计划',
};

/**
 * DSH 风格的一句话过程摘要:按出现次数从多到少取前三类,多余用「等」收尾。
 * 例:执行了命令，修改了文件等
 */
export function processSummary(items: ChatMessage[]): string {
  const counts = new Map<string, number>();
  const bump = (label: string) => counts.set(label, (counts.get(label) ?? 0) + 1);
  for (const m of items) {
    if (m.role === 'breakpoint') {
      bump(m.breakpoint?.type === 'ask_user' ? '向你提问' : '等待命令确认');
    } else if (m.role === 'tool') {
      bump(TOOL_LABELS[m.toolName ?? ''] ?? '调用了工具');
    } else if (m.role === 'assistant' && m.reasoning?.trim()) {
      bump('思考了');
    }
  }
  const labels = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label]) => label);
  if (labels.length === 0) return '';
  return labels.length > 3 ? `${labels.slice(0, 3).join('，')}等` : labels.join('，');
}
