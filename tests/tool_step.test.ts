// tests/tool_step.test.ts — 对话流工具步骤卡:动作标签/标记与参数摘要
import { describe, expect, it } from 'vitest';
import { argSummary, toolMeta } from '../src/components/ToolStepCard';

describe('工具步骤卡', () => {
  it('每类工具有清晰的中文动作标签和标记', () => {
    expect(toolMeta('read_file')).toMatchObject({ label: '读取', mark: 'R' });
    expect(toolMeta('write_file')).toMatchObject({ label: '写入', mark: 'W' });
    expect(toolMeta('run_command')).toMatchObject({ label: '执行命令', mark: '$', kind: 'cmd' });
    expect(toolMeta('ask_user')).toMatchObject({ label: '向你提问', kind: 'ask' });
  });

  it('参数摘要挑出最有辨识度的字段', () => {
    expect(argSummary('read_file', { path: 'README.md' })).toBe('README.md');
    expect(argSummary('run_command', { cmd: 'python -c "print(1)"' })).toBe('python -c "print(1)"');
    expect(argSummary('ask_user', { question: '用哪种登录？' })).toBe('用哪种登录？');
    expect(argSummary('list_dir', {})).toBe('');
  });
});
