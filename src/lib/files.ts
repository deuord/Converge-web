// src/lib/files.ts — 文件相关的纯函数:字节格式化 / 路径显示 / 工具结果 → 可下载产物路径
import type { SessionFile } from '../api/types';
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

/** 把 path 的文件后缀换成指定后缀(没有后缀就直接追加),用于 md_to_html 的默认输出名 */
export function replaceExtension(path: string, ext: string): string {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  const dot = path.lastIndexOf('.');
  const base = path.slice(slash + 1);
  if (dot > slash && base.length > 0) return `${path.slice(0, dot)}${ext}`;
  return `${path}${ext}`;
}

function hasExtension(path: string): boolean {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return path.lastIndexOf('.') > slash;
}

/**
 * 从成功的工具结果里找出 AI 刚写出的文件路径(工作区相对路径),用于工具卡上的下载入口。
 * 失败结果、只读工具、没有真实写盘的回显一律返回 null。
 *
 * 各工具成功文案以后端工具实现为准:
 *   write_file  → `已写入文件{path},共{n}个字符`
 *   edit_file   → `已替换文件{path}里的目标文本（{n}处）`
 *   write_excel → `已写入 Excel {path},共 {n} 行`
 *   write_docx  → `已写入 Word 文档 {path},共 {n} 段`
 *   md_to_html  → `已把 {path} 转成 HTML:{op}(共 {n} 字符,正文已写文件、不进上下文)`
 */
export function generatedFilePath(
  toolName: string | undefined,
  args: Record<string, unknown> | undefined,
  result: string | undefined,
): string | null {
  if (!toolName || !args || !result) return null;
  const path = typeof args.path === 'string' ? args.path : '';
  if (!path) return null;
  const text = result.trim();

  if (toolName === 'write_file') {
    return text.startsWith(`已写入文件${path},`) ? path : null;
  }
  if (toolName === 'edit_file') {
    return text.startsWith(`已替换文件${path}里`) ? path : null;
  }
  if (toolName === 'write_excel') {
    return text.startsWith(`已写入 Excel ${path},`) ? path : null;
  }
  if (toolName === 'write_docx') {
    return text.startsWith(`已写入 Word 文档 ${path},`) ? path : null;
  }
  if (toolName === 'md_to_html') {
    if (!text.startsWith(`已把 ${path} 转成 HTML:`)) return null;
    const output = typeof args.output === 'string' ? args.output.trim() : '';
    if (output) {
      // 预览/下载接口只收工作区相对路径;绝对路径(完全权限档)不拼下载链接,避免猜错相对位置
      if (output.startsWith('/') || /^[A-Za-z]:[\\/]/.test(output)) return null;
      return output;
    }
    // Python Path.with_suffix('.html'):有后缀则替换,没有后缀则追加
    return hasExtension(path) ? replaceExtension(path, '.html') : `${path}.html`;
  }
  return null;
}

/**
 * 把 AI 回答里出现的文件引用(内联 code 或相对链接)匹配到当前会话的真实文件。
 * 只做命中判断,不改写原文;匹配不到就返回 null(调用方保持纯文本渲染)。
 */
export function matchSessionFile(text: string, files: SessionFile[]): string | null {
  if (!text || text.includes('\n') || text.length > 300) return null;
  const raw = text.trim().replace(/^[`"'“”]+|[`"'“”]+$/g, '');
  if (!raw) return null;
  const normalized = raw.replace(/\\/g, '/').replace(/^\.\//, '');
  const exact = files.find((f) => f.path === normalized);
  if (exact) return exact.path;
  const name = baseName(normalized);
  if (!name) return null;
  if (normalized.includes('/')) {
    // 带路径的引用必须按路径后缀匹配,不能退化成 basename(否则 foo/report.md 会错配 a/report.md)
    const suffix = files.filter((f) => f.path.endsWith(`/${normalized}`));
    return suffix.length === 1 ? suffix[0].path : null;
  }
  // 只写文件名:唯一才返回;重名时宁可不点,也别把用户带到错文件
  const matches = files.filter((f) => baseName(f.path) === name);
  return matches.length === 1 ? matches[0].path : null;
}
