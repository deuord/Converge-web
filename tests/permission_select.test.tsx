// @vitest-environment jsdom
// tests/permission_select.test.tsx — 权限四档:接口契约 + 组件下拉
//
// 这条用例守的是用户提的那个问题:"怎么动不动就让我确定命令"——档位是会话级设置,
// 四档闭集,PATCH 到 /api/v1/sessions/{id}/permission,不传 full 不能越权。
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSessionPermission, streamChat } from '../src/api/client';
import { PermissionSelect } from '../src/components/PermissionSelect';

afterEach(() => vi.unstubAllGlobals());

describe('setSessionPermission', () => {
  it('PATCH 会话权限并解包 data', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 200,
        message: 'ok',
        data: {
          session_id: 's1', title: null, pending: null, permission_mode: 'readonly',
          created_at: '2026-12-13T00:00:00Z', updated_at: '2026-12-13T00:00:00Z',
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const row = await setSessionPermission('s1', 'readonly');
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/sessions/s1/permission', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'readonly' }),
      signal: undefined,
    });
    expect(row.permission_mode).toBe('readonly');
  });
});

describe('streamChat 带权限档位', () => {
  it('permission_mode 进请求体:首条消息就带上,不用先建会话再 PATCH', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: {
        getReader() {
          let sent = false;
          return {
            read() {
              if (sent) return Promise.resolve({ done: true, value: undefined });
              sent = true;
              return Promise.resolve({ done: false, value: new TextEncoder().encode('data: {"type":"done"}\n\n') });
            },
          };
        },
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    await streamChat({ content: 'hi', permission_mode: 'auto' }, () => {});
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.permission_mode).toBe('auto');
  });
});

describe('PermissionSelect', () => {
  it('四档全在,顺序从保守到放开,当前值选中', () => {
    render(<PermissionSelect value='workspace' onChange={() => {}} />);
    const select = screen.getByTitle(/权限模式/) as HTMLSelectElement;
    expect(select.value).toBe('workspace');
    expect([...select.options].map((o) => o.value)).toEqual(['readonly', 'workspace', 'auto', 'full']);
    expect([...select.options].map((o) => o.textContent)).toEqual([
      '仅可查看', '工作区内修改', '自主审查', '完全权限',
    ]);
  });
});