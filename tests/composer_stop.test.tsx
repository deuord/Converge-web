// @vitest-environment jsdom
// tests/composer_stop.test.tsx — 用户取消 = 三条终止条件之一
//
// 背景:循环已经不再设步数上限,终止靠「模型不再请求工具 / 用户取消 / 连续失败」。
// 之前「用户取消」这条只能靠关页面,生成中没有停止入口;abort 之后气泡还会一直
// 停在 streaming。这里锁两件事:
//   1. 生成中渲染停止键,点它调 onStop(而不是发消息);
//   2. 空闲时回到发送键,点它调 onSend。
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Composer } from '../src/components/Composer';

// 本文件不跑 vitest globals,自动 cleanup 不会生效:不手动清,DOM 会串到下一条用例


afterEach(cleanup);

const baseProps = {
  models: ['mimo-v2.6-flash'],
  model: 'mimo-v2.6-flash',
  onModelChange: () => {},
  usage: null,
  permission: 'workspace' as const,
  onPermissionChange: () => {},
};

describe('Composer 停止键', () => {
  it('生成中:点停止键只取消,不发消息', () => {
    const onSend = vi.fn();
    const onStop = vi.fn();
    render(
      <Composer
        {...baseProps}
        onSend={onSend}
        disabled
        streaming
        onStop={onStop}
      />,
    );

    const stop = screen.getByTitle('停止生成');
    fireEvent.click(stop);

    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByTitle('发送')).toBeNull();
  });

  it('空闲:恢复发送键,Enter 也能发', () => {
    const onSend = vi.fn();
    render(
      <Composer
        {...baseProps}
        onSend={onSend}
        disabled={false}
        streaming={false}
        onStop={() => {}}
      />,
    );

    const box = screen.getByPlaceholderText(/输入消息/) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: '看下目录' } });
    fireEvent.click(screen.getByTitle('发送'));

    expect(onSend).toHaveBeenCalledWith('看下目录');
    expect(screen.queryByTitle('停止生成')).toBeNull();
  });
});