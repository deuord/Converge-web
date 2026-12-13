// tests/usage_bar.test.ts — 状态条:数字格式化 + 用量接口契约
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSessionUsage } from '../src/api/client';
import { formatPercent, formatRate, formatTokens } from '../src/lib/format';

afterEach(() => vi.unstubAllGlobals());

describe('formatTokens', () => {
  it('千位以下原样,千/百万缩写成 K/M', () => {
    expect(formatTokens(0)).toBe('0');
    expect(formatTokens(999)).toBe('999');
    expect(formatTokens(1200)).toBe('1.2K');
    expect(formatTokens(151_000)).toBe('151K');
    expect(formatTokens(11_200_000)).toBe('11.2M');
    expect(formatTokens(1_234_567)).toBe('1.2M');
  });

  it('负数/NaN 兜底为 0,不把异常数字画到界面上', () => {
    expect(formatTokens(-5)).toBe('0');
    expect(formatTokens(Number.NaN)).toBe('0');
  });
});

describe('formatPercent', () => {
  it('高比例取整,低比例留一位小数', () => {
    expect(formatPercent(0.9732)).toBe('97%');
    expect(formatPercent(0.0932)).toBe('9.3%');
    expect(formatPercent(0.09)).toBe('9.0%');
  });

  it('越界钳到 0~100%', () => {
    expect(formatPercent(1.4)).toBe('100%');
    expect(formatPercent(-0.2)).toBe('0.0%');
  });
});

describe('formatRate', () => {
  it('取整成 tok/s;null 表示没数据', () => {
    expect(formatRate(272.4)).toBe('272 tok/s');
    expect(formatRate(null)).toBeNull();
  });
});

describe('fetchSessionUsage', () => {
  it('GET /api/v1/sessions/{id}/usage 并解包 data', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 200,
        message: 'ok',
        data: {
          session_id: 's1', turns: 14, steps: 151, prompt_tokens: 11_000_000,
          completion_tokens: 200_000, cached_tokens: 10_670_000, total_tokens: 11_200_000,
          cache_hit_rate: 0.97, tokens_per_second: 272.4, avg_latency_ms: 1234.5,
          context: { tokens: 12_000, window: 128_000, ratio: 0.0938 },
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const data = await fetchSessionUsage('s1');
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/sessions/s1/usage', { signal: undefined });
    expect(data.turns).toBe(14);
    expect(data.context.ratio).toBe(0.0938);
  });

  it('HTTP 非 2xx 抛异常(由 hook 静默降级)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    await expect(fetchSessionUsage('gone')).rejects.toThrow('HTTP 404');
  });
});
