// tests/files_lib.test.ts — v3.2 文件相关纯函数:
// 大小显示、路径显示、以及「工具结果 → 可下载产物路径」的识别规则。
import { describe, expect, it } from 'vitest';
import type { SessionFile } from '../src/api/types';
import { baseName, formatBytes, generatedFilePath, matchSessionFile, replaceExtension } from '../src/lib/files';

describe('formatBytes', () => {
  it('按 B / KB / MB 分档,KB 在 10 KB 以下保留一位小数', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(10240)).toBe('10 KB');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(1024 * 1024 * 3)).toBe('3.0 MB');
  });

  it('非法或负数返回空串,不显示 NaN/undefined', () => {
    expect(formatBytes(-1)).toBe('');
    expect(formatBytes(Number.NaN)).toBe('');
  });
});

describe('baseName / replaceExtension', () => {
  it('只取最后一段,兼容正反斜杠和末尾斜杠', () => {
    expect(baseName('reports/2026/q4.md')).toBe('q4.md');
    expect(baseName('C:\\docs\\周报.docx')).toBe('周报.docx');
    expect(baseName('folder/')).toBe('folder');
  });

  it('默认输出名:有后缀替换,没有后缀追加', () => {
    expect(replaceExtension('reports/q4.md', '.html')).toBe('reports/q4.html');
    expect(replaceExtension('a.b.c.md', '.html')).toBe('a.b.c.html');
    expect(replaceExtension('reports/notes', '.html')).toBe('reports/notes.html');
    // 目录名里的点不能被当成后缀
    expect(replaceExtension('v1.0/notes', '.html')).toBe('v1.0/notes.html');
  });
});

describe('generatedFilePath:只认真正写盘成功的工具结果', () => {
  it('write_file / edit_file / write_excel / write_docx 的成功文案 → 取 args.path', () => {
    const cases: Array<[string, string, Record<string, unknown>, string]> = [
      ['write_file', 'out/report.md', {}, '已写入文件out/report.md,共 120 个字符'],
      ['edit_file', 'notes/todo.md', { old_str: 'a', new_str: 'b' }, '已替换文件notes/todo.md里的目标文本（2处）'],
      ['write_excel', 'out/明细.xlsx', {}, '已写入 Excel out/明细.xlsx,共 30 行'],
      ['write_docx', 'out/报告.docx', {}, '已写入 Word 文档 out/报告.docx,共 5 段'],
    ];
    for (const [toolName, path, extra, result] of cases) {
      expect(generatedFilePath(toolName, { path, ...extra }, result)).toBe(path);
    }
  });

  it('失败结果、路径不一致、只读工具一律 null', () => {
    expect(generatedFilePath('write_file', { path: 'a.md' }, '写入失败: 权限不足')).toBeNull();
    expect(generatedFilePath('write_file', { path: 'a.md' }, '已写入文件b.md,共 3 个字符')).toBeNull();
    expect(generatedFilePath('read_file', { path: 'a.md' }, '已写入文件a.md,共 3 个字符')).toBeNull();
    expect(generatedFilePath('write_file', {}, '已写入文件,共 3 个字符')).toBeNull();
    expect(generatedFilePath('write_file', { path: 'a.md' }, undefined)).toBeNull();
    expect(generatedFilePath(undefined, { path: 'a.md' }, '已写入文件a.md,共 3 个字符')).toBeNull();
  });

  it('md_to_html:显式相对 output 优先;绝对路径不拼相对下载', () => {
    const ok = '已把 docs/guide.md 转成 HTML:out/guide.html(共 88 字符,正文已写文件、不进上下文)';
    expect(generatedFilePath('md_to_html', { path: 'docs/guide.md', output: 'out/guide.html' }, ok))
      .toBe('out/guide.html');
    expect(generatedFilePath('md_to_html', { path: 'docs/guide.md', output: '/tmp/guide.html' }, ok))
      .toBeNull();
    expect(generatedFilePath('md_to_html', { path: 'docs/guide.md', output: 'C:\\tmp\\guide.html' }, ok))
      .toBeNull();
  });

  it('md_to_html:未传 output 时按 Path.with_suffix 规则推断', () => {
    const withExt = '已把 docs/guide.md 转成 HTML:docs/guide.html(共 88 字符,正文已写文件、不进上下文)';
    expect(generatedFilePath('md_to_html', { path: 'docs/guide.md' }, withExt)).toBe('docs/guide.html');
    const noExt = '已把 docs/guide 转成 HTML:docs/guide.html(共 88 字符,正文已写文件、不进上下文)';
    expect(generatedFilePath('md_to_html', { path: 'docs/guide' }, noExt)).toBe('docs/guide.html');
    // 转换失败(结果没写「已把 … 转成 HTML」)不能给出下载入口
    expect(generatedFilePath('md_to_html', { path: 'docs/guide.md' }, '转换失败: 文件不存在'))
      .toBeNull();
  });
});


function file(path: string): SessionFile {
  return { path, size: 10, modified_at: '2026-12-26T08:00:00Z', source: 'generated', has_diff: false };
}

describe('matchSessionFile:回答里的文件引用只指向当前会话真实文件', () => {
  it('精确路径、./ 前缀、反斜杠都命中', () => {
    const files = [file('out/report.md'), file('src/a.ts')];
    expect(matchSessionFile('out/report.md', files)).toBe('out/report.md');
    expect(matchSessionFile('./out/report.md', files)).toBe('out/report.md');
    expect(matchSessionFile('out\\report.md', files)).toBe('out/report.md');
    expect(matchSessionFile('`out/report.md`', files)).toBe('out/report.md');
  });

  it('只写文件名时在 basename 唯一的情况下命中(如 AI 常写 report.md)', () => {
    const files = [file('out/report.md'), file('notes/a.txt')];
    expect(matchSessionFile('report.md', files)).toBe('out/report.md');
    expect(matchSessionFile('a.txt', files)).toBe('notes/a.txt');
  });

  it('重名 basename 有歧义:可写路径后缀消歧,否则不命中', () => {
    const files = [file('a/q4.md'), file('b/q4.md')];
    expect(matchSessionFile('q4.md', files)).toBeNull();
    expect(matchSessionFile('b/q4.md', files)).toBe('b/q4.md');
  });

  it('会话里没有的文件、多行文本、超长文本都不硬匹配', () => {
    const files = [file('report.md')];
    expect(matchSessionFile('report.pdf', files)).toBeNull();
    expect(matchSessionFile('line1\nreport.md', files)).toBeNull();
    expect(matchSessionFile('x'.repeat(301), files)).toBeNull();
    expect(matchSessionFile('', files)).toBeNull();
  });
});
