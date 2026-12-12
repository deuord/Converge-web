import { useCallback, useEffect, useState } from 'react';

/** 外观开关:仿 deepclear-ui 的 "dc-off-*" 机制——每个开关对应根节点一个 class,
 *  CSS 用 :global(html.dc-off-reading) 之类的选择器关闭对应效果。localStorage 持久化。
 *  做成通用结构,以后其他设置分组也能往里加。 */
export interface SettingItem {
  key: string;
  label: string;
  description: string;
}

export interface SettingGroup {
  title: string;
  items: SettingItem[];
}

/** 目前落地的设置分组。deepclear 是一组;以后可加 "通用""对话" 等分组。 */
export const APPEARANCE_GROUPS: SettingGroup[] = [
  {
    title: 'DeepClear 美化',
    items: [
      { key: 'reading', label: '阅读排版', description: '舒展段落、标题与引用，保留你的字号' },
      { key: 'code', label: '代码配色', description: '低饱和语法颜色，保持代码层次' },
      { key: 'glass', label: '毛玻璃输入框', description: '输入卡片半透明并带背景模糊' },
      { key: 'focusRing', label: '聚焦光环', description: '输入框聚焦时的柔和光环' },
      { key: 'bubbleGlow', label: '气泡柔光', description: '用户消息气泡的鲸蓝柔光' },
    ],
  },
];

const STORAGE_KEY = 'converge:appearance';
/** key → 关闭时挂到 <html> 上的 class(对齐 deepclear 的 dc-off-xxx) */
const OFF_CLASS = Object.fromEntries(
  APPEARANCE_GROUPS.flatMap((g) => g.items).map((i) => [i.key, `dc-off-${i.key.toLowerCase()}`]),
);
const DEFAULTS = Object.fromEntries(
  APPEARANCE_GROUPS.flatMap((g) => g.items).map((i) => [i.key, true]),
) as Record<string, boolean>;

/** 纯函数:把持久化数据归一成当前 schema 的开关值(坏数据/缺字段回落默认) */
export function normalizeSettings(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULTS };
  return Object.fromEntries(
    Object.keys(DEFAULTS).map((k) => [
      k,
      (raw as Record<string, unknown>)[k] === false ? false : DEFAULTS[k],
    ]),
  );
}

function load(): Record<string, boolean> {
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'));
  } catch {
    return { ...DEFAULTS };
  }
}

export function useAppearanceSettings() {
  const [values, setValues] = useState<Record<string, boolean>>(load);

  // 同步到 <html> class + localStorage
  useEffect(() => {
    for (const [key, className] of Object.entries(OFF_CLASS)) {
      document.documentElement.classList.toggle(className, values[key] === false);
    }
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(values)); } catch { /* 隐私模式忽略 */ }
  }, [values]);

  const set = useCallback((key: string, value: boolean) => {
    setValues((prev) => ({ ...prev, [key]: value }));
  }, []);
  const reset = useCallback(() => setValues({ ...DEFAULTS }), []);

  return { values, set, reset };
}
