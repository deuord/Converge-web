// tests/dot_field.test.ts — 点阵场的栅格几何(deepclear 4px 栅格)
import { describe, expect, it } from 'vitest';
import { dotPositions } from '../src/components/DotField';

describe('点阵场', () => {
  it('按 pitch 铺点,含右/下边界补格', () => {
    const pts = dotPositions(8, 8, 4);
    expect(pts).toEqual([
      [0, 0], [4, 0], [8, 0],
      [0, 4], [4, 4], [8, 4],
      [0, 8], [4, 8], [8, 8],
    ]);
  });

  it('非整数尺寸也按步长铺,不越出 w+h+pitch 范围', () => {
    const pts = dotPositions(10, 6, 4);
    expect(pts.some(([x]) => x === 12)).toBe(true); // 10 + 4 边界
    expect(pts.every(([x, y]) => x <= 14 && y <= 10)).toBe(true);
  });

  it('pitch 越大点越稀', () => {
    expect(dotPositions(100, 100, 4).length).toBeGreaterThan(dotPositions(100, 100, 18).length);
  });
});
