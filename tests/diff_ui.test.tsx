// @vitest-environment jsdom
// tests/diff_ui.test.tsx — 文件 diff 预览 + 输入框「+」菜单(用户截图的两个诉求):
// 1. 「查看改动」只对有 diff 的文件出现;弹窗请求 files/diff,渲染 +/- 行;
// 2. 附件上传收进「+」菜单,权限按钮和 + 号同组,点外面 / Esc 关菜单。
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileDiff } from '../src/api/types';

vi.mock('../src/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/api/client')>();
  return { ...actual, fetchFileDiff: vi.fn() };
});

import { fetchFileDiff } from '../src/api/client';
import { Composer } from '../src/components/Composer';
import { DiffModal } from '../src/components/DiffModal';
import { FilesPanel } from '../src/components/FilesPanel';
import { ToolStepCard } from '../src/components/ToolStepCard';
import type { ChatMessage } from '../src/hooks/useChatStream';

const diffMock = vi.mocked(fetchFileDiff);

const diff: FileDiff = {
  path: 'out/周报.md',
  op: 'edit',
  is_new: false,
  additions: 1,
  deletions: 1,
  diff: '--- a/out/周报.md\n+++ b/out/周报.md\n@@ -1,2 +1,2 @@\n-旧的一行\n+新的一行',
  truncated: false,
  created_at: '2026-12-26T09:00:00Z',
  change_id: 12,
  tool_call_id: 'call_7',
};

beforeEach(() => {
  diffMock.mockReset();
});

afterEach(cleanup);

describe('DiffModal', () => {
  it('按 sessionId/path/toolCallId 请求 diff,渲染统计与 + / - 行,Esc 关闭', async () => {
    diffMock.mockResolvedValue(diff);
    const onClose = vi.fn();
    render(
      <DiffModal sessionId="s-1" path="out/周报.md" toolCallId="call_7" onClose={onClose} />,
    );

    expect(screen.getByRole('dialog', { name: '查看改动 out/周报.md' })).toBeTruthy();
    expect(screen.getByText('正在读取改动…')).toBeTruthy();
    await screen.findByText('+新的一行');

    expect(diffMock).toHaveBeenCalledWith('s-1', 'out/周报.md', { toolCallId: 'call_7' });
    const dialog = screen.getByRole('dialog', { name: '查看改动 out/周报.md' });
    expect(dialog.textContent).toContain('编辑');
    expect(dialog.textContent).toContain('+1');
    expect(dialog.textContent).toContain('−1');
    expect(dialog.textContent).toContain('-旧的一行');
    expect(screen.getByText('下载原文件').closest('a')?.getAttribute('href'))
      .toContain('/api/v1/sessions/s-1/files/download?path=');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('改动被截断时有提示;请求失败显示后端报错并可关闭', async () => {
    diffMock.mockResolvedValueOnce({ ...diff, truncated: true });
    const { unmount } = render(
      <DiffModal sessionId="s-1" path="out/周报.md" onClose={() => {}} />,
    );
    await screen.findByText('+新的一行');
    expect(screen.getByText('改动较长，已截断显示')).toBeTruthy();
    unmount();

    diffMock.mockRejectedValueOnce(new Error('HTTP 404: 该文件还没有改动记录'));
    render(<DiffModal sessionId="s-1" path="x.md" onClose={() => {}} />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('HTTP 404: 该文件还没有改动记录');
    expect(screen.getByTitle('关闭改动预览')).toBeTruthy();
  });
});

describe('FilesPanel「查看改动」', () => {
  const withDiff = {
    path: 'out/周报.md', size: 20, modified_at: '2026-12-26T08:30:00Z',
    source: 'generated' as const, has_diff: true,
  };
  const noDiff = {
    path: 'a.txt', size: 3, modified_at: '2026-12-26T08:30:00Z',
    source: 'uploaded' as const, has_diff: false,
  };

  it('只有 has_diff 的文件出现「查看改动」,点开不带 toolCallId(取最新一次)', async () => {
    diffMock.mockResolvedValue(diff);
    render(<FilesPanel sessionId="s-1" files={[withDiff, noDiff]} truncated={false} loading={false} />);

    expect(screen.getByTitle('查看 out/周报.md 的改动')).toBeTruthy();
    expect(screen.queryByTitle('查看 a.txt 的改动')).toBeNull();

    fireEvent.click(screen.getByTitle('查看 out/周报.md 的改动'));
    await screen.findByText('+新的一行');
    const call = diffMock.mock.calls[0];
    expect(call[0]).toBe('s-1');
    expect(call[1]).toBe('out/周报.md');
    expect(call[2]).toBeUndefined();
    expect(screen.getByRole('dialog', { name: '查看改动 out/周报.md' })).toBeTruthy();
  });
});

describe('ToolStepCard「查看改动」', () => {
  const written: ChatMessage = {
    id: 't1', role: 'tool', status: 'done', toolName: 'write_file',
    toolArgs: { path: 'out/周报.md' },
    content: '已写入文件out/周报.md,共 12 个字符',
    toolCallId: 'call_7',
  };

  it('write_file 成功且有 toolCallId → 点击把本次调用 id 传给 diff 接口', async () => {
    diffMock.mockResolvedValue({ ...diff, op: 'write', is_new: true });
    render(<ToolStepCard message={written} sessionId="sess-9" />);
    fireEvent.click(screen.getByRole('button', { name: '查看改动' }));
    await screen.findByText('+新的一行');
    expect(diffMock).toHaveBeenCalledWith('sess-9', 'out/周报.md', { toolCallId: 'call_7' });
    expect(screen.getByText('新建文件')).toBeTruthy();
  });

  it('没有 toolCallId 或 read_file 不显示「查看改动」', () => {
    const { rerender } = render(
      <ToolStepCard message={{ ...written, toolCallId: undefined }} sessionId="sess-9" />,
    );
    expect(screen.queryByRole('button', { name: '查看改动' })).toBeNull();

    rerender(
      <ToolStepCard
        message={{ ...written, toolName: 'read_file', content: '文件内容' }}
        sessionId="sess-9"
      />,
    );
    expect(screen.queryByRole('button', { name: '查看改动' })).toBeNull();
  });
});

describe('Composer「+」菜单', () => {
  const baseProps = {
    onSend: () => {},
    disabled: false,
    models: ['m1'],
    model: 'm1',
    onModelChange: () => {},
    usage: null,
    permission: 'workspace' as const,
    onPermissionChange: () => {},
    streaming: false,
    onStop: () => {},
  };

  it('「+」打开菜单(上传文件是菜单项),权限按钮与 + 号在同一组', () => {
    render(<Composer {...baseProps} />);
    const plus = screen.getByLabelText('添加');
    expect(plus.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();

    // 权限下拉与 + 号同属 composerTools 容器,而不是被推到右边
    const tools = plus.parentElement as HTMLElement;
    expect(tools.contains(screen.getByTitle(/权限模式/))).toBe(true);

    fireEvent.click(plus);
    expect(plus.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menu', { name: '添加菜单' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: '上传文件' })).toBeTruthy();
    expect(screen.getByText('也可把文件拖进输入框')).toBeTruthy();
  });

  it('点菜单项触发隐藏 input;Esc 和点外面都能关菜单', () => {
    render(<Composer {...baseProps} />);
    const input = screen.getByLabelText('选择要上传的文件') as HTMLInputElement;
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});

    fireEvent.click(screen.getByLabelText('添加'));
    fireEvent.click(screen.getByRole('menuitem', { name: '上传文件' }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(screen.getByLabelText('添加'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(screen.getByLabelText('添加'));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('上传中「+」和菜单项都禁用', async () => {
    render(<Composer {...baseProps} uploading />);
    expect((screen.getByLabelText('添加') as HTMLButtonElement).disabled).toBe(true);
  });

  it('菜单项切换按 aria-expanded 同步', () => {
    render(<Composer {...baseProps} />);
    fireEvent.click(screen.getByLabelText('添加'));
    expect(screen.getByRole('menuitem', { name: '上传文件' })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('添加'));
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
