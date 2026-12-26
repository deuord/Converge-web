// @vitest-environment jsdom
// tests/upload_flow.test.tsx — v3.2 真实上传链路(通过 useChatStream + 真实 client 发请求,只 mock fetch):
//   1. 没有会话先 POST /api/v1/sessions;文件以 multipart 的 file 字段上传到新会话;
//   2. 成功后进 files(列表来自后端 GET)和 attachments(chip);移除附件只影响 chip;
//   3. 已有会话复用、不重复建;坏文件单独报错、好文件照常进附件;同一 path 不重复挂 chip;
//   4. 发送消息时把附件路径拼进请求 content 并清空 chip,SSE 正常落消息。
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionFile, SessionSummary } from '../src/api/types';
import { useChatStream } from '../src/hooks/useChatStream';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

interface RecordedCall {
  url: string;
  method: string;
  init?: RequestInit;
}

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

function installBackend() {
  const calls: RecordedCall[] = [];
  let sessionRow: SessionSummary | null = null;
  let uploaded: SessionFile[] = [];
  const usage = {
    session_id: 'sess-new',
    turns: 1, steps: 1, prompt_tokens: 10, completion_tokens: 5, cached_tokens: 0,
    total_tokens: 15, cache_hit_rate: 0, tokens_per_second: null, avg_latency_ms: null,
    context: { tokens: 10, window: 128000, ratio: 0.0001 },
  };
  const uploadsSeen: File[] = [];

  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, init });

    if (url === '/api/v1/sessions?page=1&page_size=100' && method === 'GET') {
      return jsonResponse({ items: sessionRow ? [sessionRow] : [], total: sessionRow ? 1 : 0 });
    }
    if (url === '/api/v1/sessions' && method === 'POST') {
      sessionRow = {
        session_id: 'sess-new',
        title: null,
        pending: null,
        permission_mode: 'workspace',
        created_at: '2026-12-26T08:00:00Z',
        updated_at: '2026-12-26T08:00:00Z',
      };
      return jsonResponse(sessionRow);
    }
    if (url === '/api/v1/sessions/sess-new/files' && method === 'POST') {
      const form = init?.body;
      if (!(form instanceof FormData)) throw new Error('上传请求体必须是 FormData');
      const file = form.get('file');
      if (!(file instanceof File)) throw new Error('FormData 缺少 file 字段');
      uploadsSeen.push(file);
      if (file.name === 'huge.bin') {
        return jsonResponse('文件大小超过上限（20 MB）', 413);
      }
      // 后端对重名会改名成 report (1).md;这里为了让“同 path 不重复挂 chip”可测,
      // 故意让同名文件返回同一个 path(真实重名由后端 tests/test_files_api.py 覆盖)。
      const existing = uploaded.find((f) => f.path === file.name);
      const row: SessionFile = existing ?? {
        path: file.name,
        size: file.size,
        modified_at: '2026-12-26T08:00:00Z',
        source: 'uploaded',
        has_diff: false,
      };
      if (!existing) uploaded = [...uploaded, row];
      return jsonResponse(row);
    }
    if (url === '/api/v1/sessions/sess-new/files' && method === 'GET') {
      return jsonResponse({ items: uploaded, truncated: false });
    }
    if (url === '/api/v1/sessions/sess-new/usage' && method === 'GET') {
      return jsonResponse(usage);
    }
    if (url === '/api/v1/chat' && method === 'POST') {
      return sseResponse(
        'data: {"type":"session","session_id":"sess-new"}\n\n' +
        'data: {"type":"chunk","content":"好的"}\n\n' +
        'data: {"type":"done"}\n\n',
      );
    }
    throw new Error(`测试未预期的请求: ${method} ${url}`);
  });

  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock, uploadsSeen };
}

describe('useChatStream 上传链路', () => {
  it('首次上传先建会话,multipart 带上原文件,成功后进 files 与 attachments', async () => {
    const { calls, uploadsSeen } = installBackend();
    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(calls.some((c) => c.url.startsWith('/api/v1/sessions?'))).toBe(true));

    const report = new File(['# 周报\n内容'], 'report.md', { type: 'text/markdown' });
    await act(async () => {
      await result.current.uploadFiles([report]);
    });

    await waitFor(() => expect(result.current.files.map((f) => f.path)).toEqual(['report.md']));

    expect(result.current.sessionId).toBe('sess-new');
    expect(result.current.files).toEqual([{
      path: 'report.md', size: report.size, modified_at: '2026-12-26T08:00:00Z', source: 'uploaded', has_diff: false,
    }]);
    expect(result.current.attachments.map((f) => f.path)).toEqual(['report.md']);
    expect(result.current.uploading).toBe(false);
    expect(result.current.uploadError).toBeNull();

    // POST 顺序:先建会话,再用该会话 id 上传
    const posts = calls.filter((c) => c.method === 'POST').map((c) => c.url);
    expect(posts).toEqual(['/api/v1/sessions', '/api/v1/sessions/sess-new/files']);
    // 真的把 File 放进了 multipart 的 file 字段,不是空请求
    expect(uploadsSeen).toHaveLength(1);
    expect(uploadsSeen[0]).toBe(report);
    const uploadCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/files'));
    expect(uploadCall?.init?.body).toBeInstanceOf(FormData);
    const sent = (uploadCall?.init?.body as FormData).get('file') as File;
    expect(sent.name).toBe('report.md');
    expect(sent.type).toBe('text/markdown');
    expect(sent.size).toBe(report.size);
    // 不手动设 Content-Type,让浏览器带 multipart boundary
    expect(uploadCall?.init?.headers).toBeUndefined();
    // 上传后列表真的来自后端 GET,而不是前端凭空拼出来的
    expect(calls.some((c) => c.method === 'GET' && c.url === '/api/v1/sessions/sess-new/files')).toBe(true);

    // 移除附件只清 chip,工作区里的文件仍保留在 files
    act(() => result.current.removeAttachment('report.md'));
    expect(result.current.attachments).toEqual([]);
    expect(result.current.files.map((f) => f.path)).toEqual(['report.md']);
  });

  it('已有会话复用不重复建;坏文件报错不影响好文件;同 path 的 chip 不重复', async () => {
    const { calls } = installBackend();
    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));

    const report = new File(['v1'], 'report.md', { type: 'text/markdown' });
    await act(async () => { await result.current.uploadFiles([report]); });
    await waitFor(() => expect(result.current.attachments).toHaveLength(1));

    const huge = new File([new Uint8Array(8)], 'huge.bin', { type: 'application/octet-stream' });
    const notes = new File(['notes'], 'notes.txt', { type: 'text/plain' });
    await act(async () => { await result.current.uploadFiles([huge, notes, report]); });

    expect(result.current.uploading).toBe(false);
    expect(result.current.sessionId).toBe('sess-new');
    expect(calls.filter((c) => c.method === 'POST' && c.url === '/api/v1/sessions')).toHaveLength(1);

    await waitFor(() => expect(result.current.files).toHaveLength(2));
    expect(result.current.files.map((f) => f.path).sort()).toEqual(['notes.txt', 'report.md']);
    // 失败的 huge.bin 不进 chip;同 path 的 report.md 也不重复挂
    expect(result.current.attachments.map((f) => f.path)).toEqual(['report.md', 'notes.txt']);
    expect(result.current.uploadError).toBe('huge.bin: HTTP 413: 文件大小超过上限（20 MB）');
  });

  it('发送消息把附件路径带进 content 并清空附件;SSE 回复落到 assistant 气泡', async () => {
    const { calls } = installBackend();
    const { result } = renderHook(() => useChatStream());
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));

    const report = new File(['v1'], 'report.md', { type: 'text/markdown' });
    await act(async () => { await result.current.uploadFiles([report]); });
    await waitFor(() => expect(result.current.attachments.map((f) => f.path)).toEqual(['report.md']));

    await act(async () => {
      result.current.send('总结一下', 'm1', 'workspace');
      await Promise.resolve();
    });
    await waitFor(() => {
      const assistant = result.current.messages.find((m) => m.role === 'assistant');
      expect(assistant?.content).toBe('好的');
      expect(assistant?.status).toBe('done');
    });
    await waitFor(() => expect(result.current.usage?.session_id).toBe('sess-new'));

    const expected = '总结一下\n\n（已上传到当前会话工作区的文件：report.md）';
    const chatCall = calls.find((c) => c.method === 'POST' && c.url === '/api/v1/chat');
    expect(chatCall).toBeTruthy();
    const body = JSON.parse(String(chatCall?.init?.body));
    expect(body).toEqual({
      content: expected,
      session_id: 'sess-new',
      model: 'm1',
      permission_mode: 'workspace',
    });

    expect(result.current.streaming).toBe(false);
    expect(result.current.attachments).toEqual([]);
    const userMsg = result.current.messages.find((m) => m.role === 'user');
    expect(userMsg?.content).toBe(expected);
  });
});
