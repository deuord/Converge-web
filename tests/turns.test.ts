// tests/turns.test.ts — 对话时间线分组与过程摘要的纯函数逻辑
import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../src/hooks/useChatStream';
import {
  answerText,
  groupTurns,
  isTurnStreaming,
  isTurnWaiting,
  processItems,
  processSummary,
} from '../src/lib/turns';

const msg = (patch: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'role'>): ChatMessage => ({
  content: '', status: 'done', ...patch,
});

describe('groupTurns', () => {
  it('按 user 消息切轮,工具/思考都归到该轮的 items', () => {
    const rows = [
      msg({ id: 'u1', role: 'user', content: '第一问' }),
      msg({ id: 'a1', role: 'assistant', content: '先看看', reasoning: '思考A' }),
      msg({ id: 't1', role: 'tool', toolName: 'read_file', toolArgs: { path: 'a.md' }, content: 'A' }),
      msg({ id: 'u2', role: 'user', content: '第二问' }),
      msg({ id: 'a2', role: 'assistant', content: '答2' }),
    ];
    const turns = groupTurns(rows);
    expect(turns).toHaveLength(2);
    expect(turns.map((t) => t.user?.id)).toEqual(['u1', 'u2']);
    expect(turns[0].items.map((m) => m.id)).toEqual(['a1', 't1']);
    expect(turns[1].items.map((m) => m.id)).toEqual(['a2']);
  });

  it('历史残缺时没有 user 的开头残片也成一轮(user=null)', () => {
    const turns = groupTurns([msg({ id: 'a0', role: 'assistant', content: '残片' })]);
    expect(turns).toHaveLength(1);
    expect(turns[0].user).toBeNull();
    expect(turns[0].items[0].id).toBe('a0');
  });
});

describe('processItems / answerText', () => {
  it('过程只含思考、工具和断点;正文=所有 assistant content 合并', () => {
    const [turn] = groupTurns([
      msg({ id: 'u', role: 'user', content: '问题' }),
      msg({ id: 'a1', role: 'assistant', content: '先读一下。', reasoning: '要想清楚' }),
      msg({ id: 't', role: 'tool', toolName: 'read_file', content: '内容' }),
      msg({
        id: 'b', role: 'breakpoint', breakpoint: {
          type: 'confirm_request', step: 1, tool_call_id: 'c', cmd: 'rm x', cwd: '.', summary: '删除',
        },
      }),
      msg({ id: 'a2', role: 'assistant', content: '结论是 42。' }),
    ]);
    expect(processItems(turn).map((m) => m.id)).toEqual(['a1', 't', 'b']);
    expect(answerText(turn)).toBe('先读一下。\n\n结论是 42。');
    // 普通 assistant 没有 reasoning 时不进过程
    expect(processItems(turn).some((m) => m.id === 'a2')).toBe(false);
  });

  it('没有过程时 processSummary 为空', () => {
    expect(processSummary([])).toBe('');
    const [turn] = groupTurns([
      msg({ id: 'u', role: 'user', content: 'q' }),
      msg({ id: 'a', role: 'assistant', content: '答' }),
    ]);
    expect(processItems(turn)).toHaveLength(0);
    expect(processSummary(processItems(turn))).toBe('');
  });
});

describe('processSummary', () => {
  it('按次数从多到少,前三类 + 等 收尾(DSH 风格)', () => {
    const items: ChatMessage[] = [
      msg({ id: 'a', role: 'assistant', content: '', reasoning: '想一想' }),
      msg({ id: 'c1', role: 'tool', toolName: 'run_command' }),
      msg({ id: 'c2', role: 'tool', toolName: 'run_command' }),
      msg({ id: 'w', role: 'tool', toolName: 'write_file' }),
      msg({ id: 'r', role: 'tool', toolName: 'read_file' }),
      msg({ id: 'd', role: 'tool', toolName: 'list_dir' }),
    ];
    expect(processSummary(items)).toBe('执行了命令，思考了，修改了文件等');
  });

  it('三类以内不加「等」;未知工具归「调用了工具」', () => {
    const items: ChatMessage[] = [
      msg({ id: 'w', role: 'tool', toolName: 'write_docx' }),
      msg({ id: 'x', role: 'tool', toolName: 'some_new_tool' }),
    ];
    expect(processSummary(items)).toBe('修改了文件，调用了工具');
  });
});

describe('isTurnStreaming / isTurnWaiting', () => {
  it('assistant streaming 算流式;未回答断点算等待;已回答就不算', () => {
    const [streamingTurn] = groupTurns([
      msg({ id: 'u', role: 'user', content: 'q' }),
      msg({ id: 'a', role: 'assistant', content: '', status: 'streaming' }),
    ]);
    expect(isTurnStreaming(streamingTurn)).toBe(true);
    expect(isTurnWaiting(streamingTurn)).toBe(false);

    const [waitingTurn] = groupTurns([
      msg({ id: 'u', role: 'user', content: 'q' }),
      msg({
        id: 'b', role: 'breakpoint', breakpoint: {
          type: 'ask_user', step: 1, tool_call_id: 'c', question: '继续吗?', options: null,
        },
      }),
    ]);
    expect(isTurnWaiting(waitingTurn)).toBe(true);
    const answered = { ...waitingTurn, items: [{ ...waitingTurn.items[0], resolved: true }] };
    expect(isTurnWaiting(answered)).toBe(false);
  });
});
