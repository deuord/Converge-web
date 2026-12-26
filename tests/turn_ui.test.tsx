// @vitest-environment jsdom
// tests/turn_ui.test.tsx — 一轮对话的过程折叠(DSH 风格)、思考过程分开显示、回答里的文件名可点定位
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionFile } from '../src/api/types';
import { ChatStream } from '../src/components/ChatStream';
import { FilesPanel } from '../src/components/FilesPanel';
import { TaskDrawer } from '../src/components/TaskDrawer';
import type { ChatMessage } from '../src/hooks/useChatStream';

afterEach(cleanup);

beforeEach(() => {
  // jsdom 没有布局,scrollIntoView 需要手工 stub
  Element.prototype.scrollIntoView = vi.fn() as unknown as typeof Element.prototype.scrollIntoView;
});

const noop = () => {};

const report: SessionFile = {
  path: 'report.md', size: 2048, modified_at: '2026-12-26T08:30:00Z', source: 'generated', has_diff: false,
};

const doneMsgs: ChatMessage[] = [
  { id: 'u1', role: 'user', content: '读一下 README', status: 'done' },
  { id: 'a1', role: 'assistant', content: '', reasoning: '我应该先读 README。', status: 'done' },
  { id: 't1', role: 'tool', toolName: 'read_file', toolArgs: { path: 'README.md' }, content: '# hi', status: 'done' },
  { id: 'a2', role: 'assistant', content: '读完了，内容是 hello。', status: 'done' },
];

describe('一轮对话的过程折叠', () => {
  it('完成后默认折叠,抬头显示已完成/步数/过程摘要,点开才有思考和工具', () => {
    render(<ChatStream messages={doneMsgs} onRetry={noop} onRespond={noop} busy={false} />);
    expect(screen.getByText('读完了，内容是 hello。')).toBeTruthy();
    expect(screen.queryByText('我应该先读 README。')).toBeNull();

    const head = screen.getByRole('button', { name: /已完成/ });
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(head.textContent).toContain('2 步');
    expect(head.textContent).toContain('思考了，读取了文件');

    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('我应该先读 README。')).toBeTruthy();
    expect(screen.getByText('读取')).toBeTruthy();
    // 思考在独立的 details 里,完成后默认不展开
    const think = screen.getByText('我应该先读 README。').closest('details');
    expect(think).toBeTruthy();
    expect(think!.open).toBe(false);
  });

  it('生成中默认展开显示正在处理;结束后自动收起', () => {
    const streaming: ChatMessage[] = [
      { id: 'u1', role: 'user', content: '想一想', status: 'done' },
      { id: 'a1', role: 'assistant', content: '', status: 'streaming', reasoning: '正在推导…' },
    ];
    const view = render(<ChatStream messages={streaming} onRetry={noop} onRespond={noop} busy />);
    const head = screen.getByRole('button', { name: /正在处理/ });
    expect(head.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('正在推导…')).toBeTruthy();

    view.rerender(
      <ChatStream
        messages={[
          { id: 'u1', role: 'user', content: '想一想', status: 'done' },
          { id: 'a1', role: 'assistant', content: '答案', status: 'done', reasoning: '正在推导…' },
        ]}
        onRetry={noop}
        onRespond={noop}
        busy={false}
      />,
    );
    expect(screen.getByRole('button', { name: /已完成/ }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('正在推导…')).toBeNull();
    expect(screen.getByText('答案')).toBeTruthy();
  });

  it('用户手动点过之后,生成完成不再强行收起/展开', () => {
    const streaming: ChatMessage[] = [
      { id: 'u1', role: 'user', content: '想一想', status: 'done' },
      { id: 'a1', role: 'assistant', content: '', status: 'streaming', reasoning: '想法' },
    ];
    const view = render(<ChatStream messages={streaming} onRetry={noop} onRespond={noop} busy />);
    const head = screen.getByRole('button', { name: /正在处理/ });
    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('false');

    view.rerender(
      <ChatStream
        messages={[
          { id: 'u1', role: 'user', content: '想一想', status: 'done' },
          { id: 'a1', role: 'assistant', content: '答案', status: 'done', reasoning: '想法' },
        ]}
        onRetry={noop}
        onRespond={noop}
        busy={false}
      />,
    );
    // 用户主动收起过,完成后仍是收起的
    expect(screen.getByRole('button', { name: /已完成/ }).getAttribute('aria-expanded')).toBe('false');
  });
});

describe('回答里的文件名可点 → 打开我的文件', () => {
  it('inline code 命中当前会话文件时变成按钮,点击回调该 path;不命中的仍是普通代码', () => {
    const onOpenFile = vi.fn();
    const msgs: ChatMessage[] = [
      { id: 'u', role: 'user', content: '做报告', status: 'done' },
      {
        id: 'a', role: 'assistant',
        content: '文件已生成：`report.md`，另见 `not-a-file.txt`。',
        status: 'done',
      },
    ];
    render(
      <ChatStream
        messages={msgs}
        onRetry={noop}
        onRespond={noop}
        busy={false}
        files={[report]}
        onOpenFile={onOpenFile}
      />,
    );
    const link = screen.getByRole('button', { name: 'report.md' });
    fireEvent.click(link);
    expect(onOpenFile).toHaveBeenCalledWith('report.md');
    expect(screen.getByText('not-a-file.txt').tagName).toBe('CODE');
  });

  it('Markdown 相对链接同样命中;外链保持普通 <a>', () => {
    const onOpenFile = vi.fn();
    const msgs: ChatMessage[] = [
      { id: 'u', role: 'user', content: '做报告', status: 'done' },
      { id: 'a', role: 'assistant', content: '看 [报告](report.md) 或 [外链](https://example.com)', status: 'done' },
    ];
    render(
      <ChatStream
        messages={msgs}
        onRetry={noop}
        onRespond={noop}
        busy={false}
        files={[report]}
        onOpenFile={onOpenFile}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '报告' }));
    expect(onOpenFile).toHaveBeenCalledWith('report.md');
    const external = screen.getByRole('link', { name: '外链' });
    expect(external.getAttribute('href')).toBe('https://example.com');
  });
});

describe('我的文件:从回答跳过来切 tab、定位高亮', () => {
  it('TaskDrawer 收到 focusPath 自动切到「我的文件」并显示该文件', () => {
    render(
      <TaskDrawer
        open
        events={[]}
        onToggle={noop}
        sessionId="s1"
        files={[report]}
        filesTruncated={false}
        filesLoading={false}
        onRefreshFiles={noop}
        focusPath="report.md"
        focusNonce={1}
      />,
    );
    const tab = screen.getByRole('tab', { name: /我的文件/ });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('report.md')).toBeTruthy();
  });

  it('FilesPanel 滚到对应文件并给出短暂高亮', () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy as unknown as typeof Element.prototype.scrollIntoView;
    const { container } = render(
      <FilesPanel
        sessionId="s1"
        files={[report]}
        truncated={false}
        loading={false}
        focusPath="report.md"
        focusNonce={1}
      />,
    );
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
    expect(container.querySelector('[data-focus-highlight="true"]')).toBeTruthy();
  });
});
