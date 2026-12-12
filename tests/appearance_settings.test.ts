// tests/appearance_settings.test.ts — 外观设置:默认值 / 坏数据回落 / 关闭项保留
import { describe, expect, it } from 'vitest';
import { APPEARANCE_GROUPS, normalizeSettings } from '../src/hooks/useAppearanceSettings';

describe('外观设置', () => {
  it('deepclear 是一组,含 5 个开关', () => {
    const dc = APPEARANCE_GROUPS.find((g) => g.title.includes('DeepClear'));
    expect(dc).toBeDefined();
    expect(dc!.items.map((i) => i.key)).toEqual(['reading', 'code', 'glass', 'focusRing', 'bubbleGlow']);
  });

  it('空数据全部默认开启', () => {
    const v = normalizeSettings({});
    expect(Object.values(v).every((x) => x === true)).toBe(true);
  });

  it('只保留 false 的关闭项,其余按默认', () => {
    const v = normalizeSettings({ reading: false, glass: false, code: true });
    expect(v.reading).toBe(false);
    expect(v.glass).toBe(false);
    expect(v.code).toBe(true);   // 显式 true
    expect(v.focusRing).toBe(true); // 未提供 → 默认
  });

  it('坏数据/非对象回落默认', () => {
    expect(normalizeSettings(null)).toEqual(normalizeSettings({}));
    expect(normalizeSettings('garbage')).toEqual(normalizeSettings({}));
    expect(normalizeSettings([1, 2, 3])).toEqual(normalizeSettings({}));
  });
});
