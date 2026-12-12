import { useState } from 'react';
import { APPEARANCE_GROUPS, type SettingGroup } from '../hooks/useAppearanceSettings';
import styles from '../styles/app.module.css';
import { SettingsIcon } from './icons';

interface Props {
  values: Record<string, boolean>;
  onSet: (key: string, value: boolean) => void;
  onReset: () => void;
  /** 外部注入更多分组,方便以后扩展(通用/对话等) */
  extraGroups?: SettingGroup[];
}

/** deepclear 风格的 SVG 胶囊开关:几何精确,不用 CSS 圆角拼圆 */
function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={styles.dcSwitch}
      data-on={on ? 'true' : undefined}
      onClick={() => onChange(!on)}
    >
      <svg width="42" height="24" viewBox="0 0 42 24" aria-hidden="true">
        <rect
          x="0.5" y="0.5" width="41" height="23" rx="11.5" ry="11.5"
          fill={on ? 'var(--accent)' : 'var(--border)'}
          stroke={on ? 'var(--accent)' : 'none'}
          strokeWidth="1"
        />
        <g style={{ transform: on ? 'translateX(18px)' : 'translateX(0px)', transition: 'transform 220ms cubic-bezier(0.22,1,0.36,1)' }}>
          <circle cx="12" cy="12" r="9" fill={on ? 'var(--bg)' : 'var(--text-muted)'} />
        </g>
      </svg>
    </button>
  );
}

/** 左下角通用设置入口:齿轮图标 + 弹出面板,按分组渲染开关。 */
export function SettingsPanel({ values, onSet, onReset, extraGroups = [] }: Props) {
  const [open, setOpen] = useState(false);
  const groups = [...APPEARANCE_GROUPS, ...extraGroups];

  return (
    <div className={styles.settingsRoot}>
      {open && (
        <div className={styles.settingsSheet} role="dialog" aria-label="设置">
          <div className={styles.settingsHeader}>
            <span>设置</span>
            <button className={styles.iconBtn} title="关闭" onClick={() => setOpen(false)}>×</button>
          </div>
          <div className={styles.settingsBody}>
            <p className={styles.settingsHint}>更改立即生效并自动保存。</p>
            {groups.map((group) => (
              <section key={group.title} className={styles.settingsGroup}>
                <h3 className={styles.settingsGroupTitle}>{group.title}</h3>
                {group.items.map((item) => (
                  <div key={item.key} className={styles.settingsRow}>
                    <div className={styles.settingsText}>
                      <span className={styles.settingsLabel}>{item.label}</span>
                      <span className={styles.settingsDesc}>{item.description}</span>
                    </div>
                    <Switch on={values[item.key] !== false} label={item.label} onChange={(v) => onSet(item.key, v)} />
                  </div>
                ))}
              </section>
            ))}
            <button className={styles.settingsReset} onClick={onReset}>恢复默认</button>
          </div>
        </div>
      )}
      <button
        className={styles.settingsTrigger}
        title="设置"
        aria-label="打开设置"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <SettingsIcon />
      </button>
    </div>
  );
}
