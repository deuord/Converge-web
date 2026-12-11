// tests/client.test.ts — v2 断点续跑:resumeChat 请求体契约(confirm 二态 / ask_user 三态)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resumeChat } from '../src/api/client';

function mockSSE(body: string) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    body: {
      getReader() {
        const encoder = new TextEncoder();
        const chunk = encoder.encode(body);
        let sent = false;
        return {
          read() {
            if (sent) return Promise.resolve({ done: true, value: undefined });
            sent = true;
            return Promise.resolve({ done: false, value: chunk });
          },
        };
      },
    },
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('resumeChat', () => {
  it('confirm 同意:approve=true 发到 /api/v1/chat/resume', async () => {
    const fetchMock = mockSSE('data: {"type":"done"}\n\n');
    const events: string[] = [];
    await resumeChat(
      {
        session_id: 's1', tool_call_id: 'call_1', kind: 'confirm', approve: true,
      },
      (ev) => events.push(ev.type),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/chat/resume');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      session_id: 's1', tool_call_id: 'call_1', kind: 'confirm', approve: true,
    });
    expect(events).toEqual(['done']);
  });

  it('ask_user answered:status/answer 正确发送,无 timeout 字段', async () => {
    const fetchMock = mockSSE('data: {"type":"chunk","content":"好"}\n\ndata: {"type":"done"}\n\n');
    const events: string[] = [];
    await resumeChat(
      {
        session_id: 's2', tool_call_id: 'call_2', kind: 'ask_user',
        status: 'answered', answer: '手机号+验证码',
      },
      (ev) => events.push(ev.type),
    );

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({
      kind: 'ask_user', status: 'answered', answer: '手机号+验证码',
    });
    expect(body).not.toHaveProperty('timeout_seconds');
    expect(body).not.toHaveProperty('timeout');
    expect(events).toEqual(['chunk', 'done']);
  });

  it('ask_user 三态:cancelled / declined 都能发', async () => {
    for (const status of ['cancelled', 'declined'] as const) {
      const fetchMock = mockSSE('data: {"type":"done"}\n\n');
      await resumeChat(
        { session_id: 's3', tool_call_id: 'call_3', kind: 'ask_user', status },
        () => {},
      );
      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body.status).toBe(status);
    }
  });

  it('HTTP 非 2xx 抛异常', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, body: null }));
    await expect(
      resumeChat({ session_id: 's', tool_call_id: 'c', kind: 'confirm', approve: true }, () => {}),
    ).rejects.toThrow('HTTP 500');
  });
});
