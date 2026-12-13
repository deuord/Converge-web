import type { ChangeEvent } from 'react';
import { PERMISSION_OPTIONS, type PermissionMode } from '../api/types';
import styles from '../styles/app.module.css';
import { ShieldIcon } from './icons';

interface Props {
  value: PermissionMode;
  onChange: (mode: PermissionMode) => void;
  disabled?: boolean;
}

/** 输入框底栏左侧的权限档位下拉(仿 DSH):决定 agent 能读写哪里、命令要不要问你。
 *  四档互斥,不是四个布尔开关——用户心智只有"现在我让它多大胆"这一件事。 */
export function PermissionSelect({ value, onChange, disabled }: Props) {
  const onSelect = (e: ChangeEvent<HTMLSelectElement>) =>
    onChange(e.target.value as PermissionMode);
  return (
    <span className={styles.permissionWrap} data-mode={value}>
      <ShieldIcon />
      <select
        className={styles.permissionSelect}
        value={value}
        onChange={onSelect}
        disabled={disabled}
        title="权限模式:只读 / 工作区内可写 / 自主审查 / 完全权限"
      >
        {PERMISSION_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}