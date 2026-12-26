// @vitest-environment jsdom
// tests/file_ui.test.tsx — v3.2 文件 UI 的真实交互:
// Composer 选文件/拖拽 → 回调;FilesPanel 列表/下载链接/预览/错误/竞态;工具卡下载入口。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FilePreview, SessionFile } from '../src/api/types';

vi.mock('../src/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/api/client')>();
  return { ...actual, fetchFilePreview: vi.fn() };
});

import { fetchFilePreview, fileDownloadUrl } from '../src/api/client';
import { Composer } from '../src/components/Composer';
import { FilesPanel } from '../src/components/FilesPanel';
import { ToolStepCard } from '../src/components/ToolStepCard';
import type { ChatMessage } from '../src/hooks/useChatStream';

const previewMock = vi.mocked(fetchFilePreview);

afterEach(cleanup);

const baseProps = {
  models: ['m1'],
  model: 'm1',
  onModelChange: () => {},
  usage: null,
  permission: 'workspace' as const,
  onPermissionChange: () => {},
};

const report: SessionFile = {
  path: 'report.md', size: 2048, modified_at: '2026-12-26T08:30:00Z', source: 'uploaded', has_diff: false,
};
const excel: SessionFile = {
  path: 'out/明细.xlsx', size: 15360, modified_at: '2026-12-26T08:31:00Z', source: 'generated', has_diff: false,
};
const chinese: SessionFile = {
  path: '中文 文件.txt', size: 100, modified_at: '', source: 'uploaded', has_diff: false,
};

describe('Composer:上传入口与附件 chip', () => {
  it('附件 chip 显示文件名和大小,点 × 回调移除', () => {
    const onRemoveAttachment = vi.fn();
    render(
      <Composer
        {...baseProps}
        onSend={() => {}}
        disabled={false}
        streaming={false}
        onStop={() => {}}
        attachments={[report]}
        onRemoveAttachment={onRemoveAttachment}
      />,
    );
    const chip = screen.getByLabelText('待发送附件');
    expect(chip.textContent).toContain('report.md');
    expect(chip.textContent).toContain('2.0 KB');
    fireEvent.click(screen.getByTitle('移除附件 report.md'));
    expect(onRemoveAttachment).toHaveBeenCalledWith('report.md');
  });

  it('点回形针触发隐藏 input;选中多个文件把 File 数组交给 onUploadFiles', () => {
    const onUploadFiles = vi.fn();
    render(
      <Composer
        {...baseProps}
        onSend={() => {}}
        disabled={false}
        streaming={false}
        onStop={() => {}}
        onUploadFiles={onUploadFiles}
      />,
    );
    const input = screen.getByLabelText('选择要上传的文件') as HTMLInputElement;
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByLabelText('添加'));
    fireEvent.click(screen.getByRole('menuitem', { name: '上传文件' }));
    expect(clickSpy).toHaveBeenCalledTimes(1);

    const a = new File(['hello'], 'a.txt', { type: 'text/plain' });
    const b = new File(['world'], 'b.md', { type: 'text/markdown' });
    fireEvent.change(input, { target: { files: [a, b] } });
    expect(onUploadFiles).toHaveBeenCalledTimes(1);
    const passed = onUploadFiles.mock.calls[0][0] as File[];
    expect(passed.map((f) => f.name)).toEqual(['a.txt', 'b.md']);
    expect(passed[0]).toBe(a);
  });

  it('把文件拖到输入卡片上:进入时显示提示,松开后交给 onUploadFiles', () => {
    const onUploadFiles = vi.fn();
    const { container } = render(
      <Composer
        {...baseProps}
        onSend={() => {}}
        disabled={false}
        streaming={false}
        onStop={() => {}}
        onUploadFiles={onUploadFiles}
      />,
    );
    const card = container.querySelector('[data-composer-card]') as HTMLDivElement;
    const file = new File(['x'], 'drag.csv', { type: 'text/csv' });
    fireEvent.dragOver(card, { dataTransfer: { types: ['Files'], files: [file] } });
    expect(card.getAttribute('data-dragging')).toBe('true');
    expect(screen.getByText('松开鼠标,把文件上传到当前会话')).toBeTruthy();
    fireEvent.drop(card, { dataTransfer: { types: ['Files'], files: [file] } });
    expect(card.getAttribute('data-dragging')).toBeNull();
    expect(onUploadFiles).toHaveBeenCalledTimes(1);
    expect(onUploadFiles.mock.calls[0][0][0].name).toBe('drag.csv');
  });

  it('上传中:回形针和发送键禁用、显示状态文案、不接收新文件', () => {
    const onUploadFiles = vi.fn();
    const onSend = vi.fn();
    const { container } = render(
      <Composer
        {...baseProps}
        onSend={onSend}
        disabled={false}
        streaming={false}
        onStop={() => {}}
        uploading
        uploadError="a.txt: HTTP 413: 文件大小超过上限"
        onUploadFiles={onUploadFiles}
      />,
    );
    expect((screen.getByLabelText('添加') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTitle('发送') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('正在上传…');
    expect(screen.getByRole('alert').textContent).toContain('HTTP 413');
    const box = screen.getByPlaceholderText(/输入消息/) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: '等一下再发' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSend).not.toHaveBeenCalled();
    const card = container.querySelector('[data-composer-card]') as HTMLDivElement;
    fireEvent.drop(card, { dataTransfer: { types: ['Files'], files: [new File(['x'], 'x.txt')] } });
    expect(onUploadFiles).not.toHaveBeenCalled();
  });
});

describe('FilesPanel:我的文件', () => {
  it('没有会话 / 加载中 / 空列表分别给出提示', () => {
    const { rerender } = render(
      <FilesPanel sessionId={null} files={[]} truncated={false} loading={false} />,
    );
    expect(screen.getByText(/还没有会话/)).toBeTruthy();
    rerender(<FilesPanel sessionId="s1" files={[]} truncated={false} loading />);
    expect(screen.getByText('正在加载文件列表…')).toBeTruthy();
    rerender(<FilesPanel sessionId="s1" files={[]} truncated={false} loading={false} />);
    expect(screen.getByText(/还没有文件/)).toBeTruthy();
  });

  it('列出真实文件:大小/来源/时间;下载链接带编码后的 path;只有可预览后缀才有预览按钮', () => {
    render(
      <FilesPanel
        sessionId="s-1"
        files={[report, excel, chinese]}
        truncated
        loading={false}
      />,
    );
    expect(screen.getByText('report.md')).toBeTruthy();
    expect(screen.getByText('out/明细.xlsx')).toBeTruthy();
    expect(screen.getByText('中文 文件.txt')).toBeTruthy();

    const reportRow = screen.getByText('report.md').closest('div')?.parentElement?.parentElement;
    expect(reportRow?.textContent).toMatch(/2\.0 KB · 上传/);
    const excelRow = screen.getByText('out/明细.xlsx').closest('div')?.parentElement?.parentElement;
    expect(excelRow?.textContent).toMatch(/15 KB · AI 生成/);

    const reportLink = screen.getByTitle('下载 report.md') as HTMLAnchorElement;
    expect(reportLink.getAttribute('href')).toBe(fileDownloadUrl('s-1', 'report.md'));
    expect(reportLink.hasAttribute('download')).toBe(true);

    const chineseLink = screen.getByTitle('下载 中文 文件.txt') as HTMLAnchorElement;
    const href = chineseLink.getAttribute('href') ?? '';
    expect(href).toContain('path=%E4%B8%AD%E6%96%87+%E6%96%87%E4%BB%B6.txt');

    expect(screen.getByTitle('预览 report.md')).toBeTruthy();
    expect(screen.getByTitle('预览 中文 文件.txt')).toBeTruthy();
    expect(screen.queryByTitle('预览 out/明细.xlsx')).toBeNull();
    expect(screen.getByTitle('下载 out/明细.xlsx')).toBeTruthy();

    expect(screen.getByText('文件较多，这里只列出前 3 个。')).toBeTruthy();
  });

  it('点预览:请求预览接口、弹层显示正文与截断提示,Esc / 关闭按钮都能关', async () => {
    previewMock.mockReset();
    previewMock.mockResolvedValue({
      path: 'report.md', content: '# 周报\n本周完成 v3.2', truncated: true,
    });
    render(<FilesPanel sessionId="s-1" files={[report]} truncated={false} loading={false} />);

    fireEvent.click(screen.getByTitle('预览 report.md'));
    const dialog = await screen.findByRole('dialog', { name: '预览 report.md' });
    expect(previewMock).toHaveBeenCalledWith('s-1', 'report.md');
    expect(dialog.textContent).toContain('# 周报');
    expect(dialog.textContent).toContain('完整内容请下载');
    expect(screen.getByText('下载原文件')).toBeTruthy();
    expect(screen.getByTitle('关闭预览')).toBeTruthy();

    fireEvent.click(screen.getByTitle('关闭预览'));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByTitle('预览 report.md'));
    await screen.findByRole('dialog', { name: '预览 report.md' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(previewMock).toHaveBeenCalledTimes(2);
  });

  it('预览失败把后端的报错显示在弹层里,仍可下载原文件', async () => {
    previewMock.mockReset();
    previewMock.mockRejectedValue(new Error('HTTP 400: 不是可在线预览的文件类型'));
    render(<FilesPanel sessionId="s-1" files={[report]} truncated={false} loading={false} />);
    fireEvent.click(screen.getByTitle('预览 report.md'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('HTTP 400: 不是可在线预览的文件类型');
    expect(screen.getByText('下载原文件')).toBeTruthy();
  });

  it('旧预览请求后返回不会覆盖后打开的新预览', async () => {
    previewMock.mockReset();
    let resolveA!: (v: FilePreview) => void;
    previewMock.mockImplementationOnce(
      () => new Promise<FilePreview>((resolve) => { resolveA = resolve; }),
    );
    previewMock.mockResolvedValueOnce({ path: 'b.txt', content: 'B 的新内容', truncated: false });
    const b: SessionFile = { ...chinese, path: 'b.txt', size: 10 };
    const a: SessionFile = { ...chinese, path: 'a.txt', size: 10 };
    render(<FilesPanel sessionId="s-1" files={[a, b]} truncated={false} loading={false} />);

    fireEvent.click(screen.getByTitle('预览 a.txt'));
    await screen.findByRole('dialog', { name: '预览 a.txt' });
    expect(screen.getByText('正在读取文件内容…')).toBeTruthy();
    fireEvent.click(screen.getByTitle('关闭预览'));

    fireEvent.click(screen.getByTitle('预览 b.txt'));
    await screen.findByText('B 的新内容');
    await act(async () => {
      resolveA({ path: 'a.txt', content: 'A 的迟到内容', truncated: false });
      await Promise.resolve();
    });
    // 弹层 a 已经关闭:迟到的 A 既不能把弹层重新打开,也不能替换成 B 的内容
    expect(screen.queryByText('A 的迟到内容')).toBeNull();
    expect(screen.getByText('B 的新内容')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: '预览 b.txt' })).toBeTruthy();
  });
});

describe('ToolStepCard:AI 生成的文件显示下载入口', () => {
  const written: ChatMessage = {
    id: 't1', role: 'tool', status: 'done', toolName: 'write_file',
    toolArgs: { path: 'out/周报.md' },
    content: '已写入文件out/周报.md,共 12 个字符',
  };

  it('有 sessionId 且工具结果确认写盘成功 → 渲染指向工作区文件的下载链接', () => {
    render(<ToolStepCard message={written} sessionId="sess-9" />);
    const link = screen.getByTitle('下载 out/周报.md') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/api/v1/sessions/sess-9/files/download?path=out%2F%E5%91%A8%E6%8A%A5.md');
    expect(link.textContent).toBe('下载 周报.md');
    expect(link.hasAttribute('download')).toBe(true);
  });

  it('没有 sessionId 或工具失败时不渲染下载链接', () => {
    const { rerender } = render(<ToolStepCard message={written} />);
    expect(screen.queryByTitle('下载 out/周报.md')).toBeNull();
    rerender(
      <ToolStepCard
        message={{ ...written, content: '写入失败: 没有权限' }}
        sessionId="sess-9"
      />,
    );
    expect(screen.queryByTitle('下载 out/周报.md')).toBeNull();
  });
});

describe('client 端文件 URL 纯函数', () => {
  it('fileDownloadUrl 编码 sessionId 与 path,避免中文/空格/问号截断', async () => {
    const { fileDownloadUrl: makeUrl, isPreviewablePath } = await import('../src/api/client');
    expect(makeUrl('s/1', '中文 文件?.md'))
      .toBe('/api/v1/sessions/s%2F1/files/download?path=%E4%B8%AD%E6%96%87+%E6%96%87%E4%BB%B6%3F.md');
    expect(isPreviewablePath('a.MD')).toBe(true);
    expect(isPreviewablePath('a.csv')).toBe(true);
    expect(isPreviewablePath('a.xlsx')).toBe(false);
  });
});

