// src/lib/format.ts — 状态条的数字格式:量级给人看,精确值放 title
// 单独成文件的原因:纯函数,不 import CSS/React,vitest 里能直接测

/** 1.2K / 11.2M:输入框状态条只显示量级 */
export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1_000) return String(Math.round(n));
  if (n < 1_000_000) {
    const k = n / 1_000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(1)}K`;
  }
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** 0.9732 → "97%";<10% 留一位小数,否则 9.4% 会被显示成 9% */
export function formatPercent(ratio: number): string {
  const safe = Number.isFinite(ratio) ? ratio : 0;
  const pct = Math.max(0, Math.min(1, safe)) * 100;
  return pct < 10 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}

/** 速率取整:272.4 → "272 tok/s";null 表示没数据,由调用方决定不渲染 */
export function formatRate(tokensPerSecond: number | null): string | null {
  if (tokensPerSecond === null || !Number.isFinite(tokensPerSecond)) return null;
  return `${Math.round(tokensPerSecond)} tok/s`;
}
