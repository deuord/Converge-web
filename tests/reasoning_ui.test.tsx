// @vitest-environment jsdom
// tests/reasoning_ui.test.tsx — 思考过程与正文分列:
//   1. live SSE 的 reasoning 事件单独累进 ChatMessage.reasoning,不混进 content;
//   2. 历史消息里的 reasoning_content 切换会话后也要恢复,不能只剩正文。
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HistoryMessage, SessionSummary } from '../src/api/types';
import { useChatStream } from '../src/hooks/useChatStream';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () =>
      status >= 300
        ? { code: status, message: String(data), data: null }
        : { code: 0, message: 'ok', data },
  } as unknown as Response;
}

function sseResponse(body: string): Response {
  const bytes = new TextEncoder().encode(body);
  return {
    ok: true,
    status: 200,
    body: {
      getReader() {
        let sent = false;
        return {
          read: async () => {
            if (sent) return { done: true, value: undefined };
            sent = true;
            return { done: false, value: bytes };
          },
        };
      },
    },
  } as unknown as Response;
}

const sessionRow: SessionSummary = {
  session_id: 'sess-r',
  title: null,
  pending: null,
  permission_mode: 'workspace',
  created_at: '2026-12-26T08:00:00Z',
  updated_at: '2026-12-26T08:00:00Z',
};

const usage = {
  session_id: 'sess-r',
  turns: 1, steps: 1, prompt_tokens: 10, completion_tokens: 5, cached_tokens: 0,
  total_tokens: 15, cache_hit_rate: 0, tokens_per_second: null, avg_latency_ms: null,
  context: { tokens: 10, window: 128000, ratio: 0.0001 },
};

function installBackend(options: { history?: HistoryMessage[] } = {}) {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${url}`);

    if (url === '/api/v1/sessions?page=1&page_size=100' && method === 'GET') {
      return jsonResponse({ items: [sessionRow], total: 1 });
    }
    if (url === '/api/v1/sessions/sess-r/messages?page=1&page_size=100' && method === 'GET') {
      return jsonResponse({
        items: options.history ?? [], total: (options.history ?? []).length, page: 1, page_size: 100,
      });
    }
    if (url === '/api/v1/sessions/sess-r/files' && method === 'GET') {
      return jsonResponse({ items: [], truncated: false });
    }
    if (url === '/api/v1/sessions/sess-r/usage' && method === 'GET') {
      return jsonResponse(usage);
    }
    if (url === '/api/v1/chat' && method === 'POST') {
      return sseResponse(
        'data: {"type":"session","session_id":"sess-r"}\n\n' +
        'data: {"type":"reasoning","content":"先想一下"}\n\n' +
        'data: {"type":"reasoning","content":"再调用工具。"}\n\n' +
        'data: {"type":"chunk","content":"我去看"}\n\n' +
        'data: {"type":"tool_call","step":1,"tool_call_id":"call_1","name":"read_file",' +
        '"args":{"path":"a.md"},"result":"OK"}\n\n' +
        'data: {"type":"reasoning","content":"再想一想。"}\n\n' +
        'data: {"type":"chunk","content":"文件看完了。"}\n\n' +
        'data: {"type":"done"}\n\n',
      );
    }
    throw new Error(`测试未预期的请求: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

describe('思考过程与正文分列', () => {
  it('live SSE 的 reasoning 单独累积,不混进正文;工具卡仍按时序插入', async () => {
    const { calls } = installBackend();
    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(calls).toContain('GET /api/v1/sessions?page=1&page_size=100'));

    await act(async () => {
      result.current.send('看一下 a.md');
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.streaming).toBe(false));

    const assistants = result.current.messages.filter((m) => m.role === 'assistant');
    expect(assistants).toHaveLength(1);
    expect(assistants[0].content).toBe('我去看文件看完了。');
    expect(assistants[0].reasoning).toBe('先想一下再调用工具。再想一想。');
    expect(assistants[0].status).toBe('done');
    expect(assistants[0].content).not.toContain('先想一下');

    const tools = result.current.messages.filter((m) => m.role === 'tool');
    expect(tools).toHaveLength(1);
    expect(tools[0].toolName).toBe('read_file');
    expect(tools[0].toolCallId).toBe('call_1');
    expect(tools[0].content).toBe('OK');
  });

  it('切换会话时从历史 reasoning_content 恢复思考过程,正文不重复携带思考', async () => {
    const history: HistoryMessage[] = [
      { seq: 1, role: 'user', content: '问题', reasoning_content: null, tool_calls: null, tool_call_id: null, created_at: '2026-12-26T08:00:00Z' },
      { seq: 2, role: 'assistant', content: '历史回答', reasoning_content: '历史思考', tool_calls: null, tool_call_id: null, created_at: '2026-12-26T08:00:01Z' },
    ];
    const { calls } = installBackend({ history });
    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(calls).toContain('GET /api/v1/sessions?page=1&page_size=100'));

    await act(async () => { result.current.selectSession('sess-r'); });
    await waitFor(() => expect(result.current.messages).toHaveLength(2));

    const assistant = result.current.messages.find((m) => m.role === 'assistant');
    expect(assistant?.content).toBe('历史回答');
    expect(assistant?.reasoning).toBe('历史思考');
  });
});
