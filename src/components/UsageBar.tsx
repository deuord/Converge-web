// 输入框下方的用量状态条:轮次/步数/速率 · token/缓存命中 · 上下文占用
// 数据来自 GET /api/v1/sessions/{id}/usage,由 useChatStream 在流结束和切会话时刷新。
import type { SessionUsage } from '../api/types';
import { formatPercent, formatRate, formatTokens } from '../lib/format';
import styles from '../styles/app.module.css';

const RING_R = 6.5;
const RING_C = 2 * Math.PI * RING_R;

/** 轮次图标:一圈箭头(像截图里的循环标记) */
function TurnsIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.4" aria-hidden="true">
      <path d="M13 8a5 5 0 1 1-1.6-3.7" strokeLinecap="round" />
      <path d="M13 2.6V5h-2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 用量图标:数据库圆柱(账本语义) */
function LedgerIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.3" aria-hidden="true">
      <ellipse cx="8" cy="4" rx="5" ry="2" />
      <path d="M3 4v8c0 1.1 2.24 2 5 2s5-.9 5-2V4" strokeLinecap="round" />
      <path d="M3 8c0 1.1 2.24 2 5 2s5-.9 5-2" strokeLinecap="round" />
      <path d="M3 12c0 1.1 2.24 2 5 2s5-.9 5-2" strokeLinecap="round" />
    </svg>
  );
}

/** 上下文占用环:比例未知(window 没配)时退化成纯文本,不画假百分比 */
function ContextRing({ usage }: { usage: SessionUsage }) {
  const { tokens, window, ratio } = usage.context;
  if (!window || ratio === null) {
    return (
      <span className={styles.usageGroup}
        title={`最近一次请求输入 ${tokens} token;模型窗口未配置(context_window),不显示占比`}>
        <span>上下文 {formatTokens(tokens)}</span>
      </span>
    );
  }
  const pct = Math.max(0, Math.min(1, ratio));
  return (
    <span className={styles.usageRing}
      title={`最近一次请求输入 ${tokens} / 窗口 ${window} token(${formatPercent(ratio)})`}>
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <circle className={styles.usageRingTrack} cx="8" cy="8" r={RING_R}
          fill="none" strokeWidth="2" />
        <circle className={styles.usageRingValue} cx="8" cy="8" r={RING_R}
          fill="none" strokeWidth="2" strokeLinecap="round"
          strokeDasharray={`${RING_C * pct} ${RING_C}`} transform="rotate(-90 8 8)" />
      </svg>
      <span>{formatPercent(ratio)}</span>
    </span>
  );
}

export function UsageBar({ usage }: { usage: SessionUsage | null }) {
  // 新会话还没调过模型:不占位,免得输入框下方先挂一条全 0 的假数据
  if (!usage || (usage.turns === 0 && usage.steps === 0)) return null;
  const rate = formatRate(usage.tokens_per_second);
  return (
    <div className={styles.usageBar} aria-label="本会话用量">
      <span className={styles.usageGroup}
        title={`本会话 ${usage.turns} 轮对话、${usage.steps} 步模型调用`}>
        <TurnsIcon />
        <span>{usage.turns} 轮 · {usage.steps} 步{rate ? ` · ${rate}` : ''}</span>
      </span>
      <span className={styles.usageDivider} aria-hidden="true" />
      <span className={styles.usageGroup}
        title={`输入 ${usage.prompt_tokens} · 输出 ${usage.completion_tokens} · 合计 ${usage.total_tokens} token`}>
        <LedgerIcon />
        <span>
          {formatTokens(usage.total_tokens)} tok
          {` · 入 ${formatTokens(usage.prompt_tokens)} · 出 ${formatTokens(usage.completion_tokens)}`}
          {usage.prompt_tokens > 0
            ? ` · 缓存 ${formatPercent(usage.cache_hit_rate)}`
            : ''}
        </span>
      </span>
      <span className={styles.usageDivider} aria-hidden="true" />
      <ContextRing usage={usage} />
    </div>
  );
}
