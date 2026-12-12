// tests/mascot.test.ts — 点阵肖像数据完整性(deepclear GIRL_GRID 移植)
import { describe, expect, it } from 'vitest';
import { GIRL_COLS, GIRL_ROWS, GIRL_GRID } from '../src/data/girlGrid';

describe('点阵肖像', () => {
  it('数据尺寸是 104x73,与 deepclear 源一致', () => {
    expect(GIRL_COLS).toBe(104);
    expect(GIRL_ROWS).toBe(73);
    expect(GIRL_GRID).toHaveLength(73);
    expect(GIRL_GRID.every((row) => row.length === 104)).toBe(true);
  });

  it('每格都是合法十六进制权重', () => {
    expect(GIRL_GRID.every((row) => /^[0-9a-f]+$/.test(row))).toBe(true);
  });

  it('非空点数量合理(肖像确有内容,不是全零或全满)', () => {
    const total = GIRL_GRID.join('').length;
    const lit = GIRL_GRID.join('').split('').filter((c) => parseInt(c, 16) > 0).length;
    expect(lit).toBeGreaterThan(total * 0.1);  // 至少 10% 有墨
    expect(lit).toBeLessThan(total * 0.9);     // 至多 90%,否则看不出形状
  });
});
