import { useEffect, useRef } from 'react';
import styles from '../styles/app.module.css';

interface TrailDot { x: number; y: number; height: number; born: number }
interface Caret { x: number; y: number; height: number; card: Element }

// 与 deepclear-ui@1.3.3 的 DcCaretTrail 完全一致,不自行调参
const LIFE = 650;
const STEP = 3;

/**
 * 打字特效 — 光标后面的蓝色点阵拖尾,移植 deepclear-ui@1.3.3 的 DcCaretTrail。
 * 光标本身由浏览器控制,这里只读取选区折叠位置,在同一行的移动之间补点,
 * 点的 alpha 随时间淡出,裁剪在输入框卡片内。点印下后不移动,只淡出。
 */
export function CaretTrail() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) return; // 尊重减少动画

    const trail: TrailDot[] = [];
    let stopped = false;
    let frame = 0;
    let last: Caret | null = null;
    let trailCard: Element | null = null;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    /** 折叠选区的位置:优先用 range 的 collapsed rect,退化到相邻文本/节点。 */
    const rectAt = (container: Node, offset: number) => {
      const range = document.createRange();
      try { range.setStart(container, offset); range.collapse(true); }
      catch { return null; }
      const collapsed = range.getBoundingClientRect();
      if (collapsed.height > 0 && (collapsed.left > 0 || collapsed.top > 0)) {
        return { left: collapsed.left, top: collapsed.top, height: collapsed.height };
      }
      const measure = (node: Node | null, side: 'start' | 'end') => {
        if (!node) return null;
        const r = document.createRange();
        r.selectNodeContents(node);
        const box = r.getBoundingClientRect();
        if (box.height === 0) return null;
        return { left: side === 'end' ? box.right : box.left, top: box.top, height: box.height };
      };
      if (container.nodeType === Node.TEXT_NODE) {
        const text = container.textContent ?? '';
        if (offset > 0) {
          const r = document.createRange();
          r.setStart(container, offset - 1); r.setEnd(container, offset);
          const box = r.getBoundingClientRect();
          if (box.height > 0) return { left: box.right, top: box.top, height: box.height };
        }
        if (text.length > 0) {
          const r = document.createRange();
          r.setStart(container, 0); r.setEnd(container, 1);
          const box = r.getBoundingClientRect();
          if (box.height > 0) return { left: box.left, top: box.top, height: box.height };
        }
        return null;
      }
      if (container.nodeType === Node.ELEMENT_NODE) {
        const children = (container as Element).childNodes;
        return measure(offset > 0 ? children[offset - 1] : null, 'end')
          || measure(offset < children.length ? children[offset] : null, 'start');
      }
      return null;
    };

    // textarea 的光标无法用 Selection Range 测量(anchorNode 是外层 DIV、rect 全 0)。
    // 标准做法:用一个和 textarea 同字体的隐藏镜像 div,放入光标前的文本,
    // 再用 Range 测最后一个字符的右缘 = 光标 x/y。
    let mirror: HTMLDivElement | null = null;
    const caretFromTextarea = (ta: HTMLTextAreaElement) => {
      if (!mirror) {
        mirror = document.createElement('div');
        mirror.setAttribute('aria-hidden', 'true');
        Object.assign(mirror.style, {
          position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap',
          wordWrap: 'break-word', top: '0', left: '-9999px',
        });
        document.body.appendChild(mirror);
      }
      const cs = getComputedStyle(ta);
      for (const prop of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'borderLeftWidth', 'borderTopWidth', 'width', 'tabSize'] as const) {
        (mirror.style as unknown as Record<string, string>)[prop] = cs[prop];
      }
      const pos = ta.selectionStart;
      const before = ta.value.slice(0, pos);
      mirror.textContent = before + '\u200b'; // 零宽字符占位光标位置
      const range = document.createRange();
      // 找到包含零宽字符的文本节点
      const walker = document.createTreeWalker(mirror, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      let target: Node | null = null, offset = 0;
      while (node) {
        const idx = node.textContent?.indexOf('\u200b') ?? -1;
        if (idx >= 0) { target = node; offset = idx; break; }
        node = walker.nextNode();
      }
      if (!target) return null;
      range.setStart(target, offset); range.setEnd(target, offset + 1);
      const box = range.getBoundingClientRect();
      const taRect = ta.getBoundingClientRect();
      const mRect = mirror.getBoundingClientRect();
      if (box.height === 0) return null;
      return {
        x: taRect.left + (box.left - mRect.left),
        y: taRect.top + (box.top - mRect.top),
        height: box.height,
      };
    };

    const caretOf = (): Caret | null => {
      const active = document.activeElement as HTMLElement | null;
      if (!active || typeof active.closest !== 'function') return null;
      const card = active.closest('[data-composer-card]');
      if (!card) return null;
      let rect: { left: number; top: number; height: number } | null = null;
      if (active.tagName === 'TEXTAREA') {
        const r = caretFromTextarea(active as HTMLTextAreaElement);
        if (r) rect = { left: r.x, top: r.y, height: r.height };
      } else {
        const editable = active.isContentEditable
          ? active
          : active.closest('[contenteditable], [role="textbox"]');
        if (!editable || !card.contains(editable)) return null;
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return null;
        const container = selection.isCollapsed ? selection.anchorNode : selection.focusNode;
        const offset = selection.isCollapsed ? selection.anchorOffset : selection.focusOffset;
        if (!container || (container !== active && !active.contains(container))) return null;
        rect = rectAt(container, offset);
      }
      if (!rect || rect.height === 0) return null;
      return { x: rect.left, y: rect.top, height: rect.height, card };
    };

    const push = (from: Caret, to: Caret, now: number) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 1.5) return;
      // 换行/跳到别处不算拖尾,只处理同一行的移动
      if (distance > 90 || Math.abs(dy) > 6) return;
      const steps = Math.max(1, Math.min(40, Math.round(distance / STEP)));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        trail.push({
          x: from.x + dx * t,
          y: from.y + (to.y - from.y) * t,
          height: to.height || 18,
          born: now - (steps - i) * 6,
        });
      }
      while (trail.length > 220) trail.shift();
    };

    const sample = () => {
      const caret = caretOf();
      if (!caret) { last = null; trailCard = null; return; }
      trailCard = caret.card;
      const now = performance.now();
      if (last && last.card === caret.card) push(last, caret, now);
      last = caret;
      wake();
    };

    const paint = () => {
      frame = 0;
      if (stopped) return;
      const w = window.innerWidth, h = window.innerHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const now = performance.now();
      while (trail.length && now - trail[0].born > LIFE) trail.shift();
      if (!trail.length) { trailCard = null; return; }

      // 裁剪到输入框卡片内
      const card = trailCard;
      if (card && card.isConnected) {
        const clip = card.getBoundingClientRect();
        const style = getComputedStyle(card);
        const radius = parseFloat(style.borderTopLeftRadius) || 12;
        ctx.save();
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') ctx.roundRect(clip.left, clip.top, clip.width, clip.height, radius);
        else ctx.rect(clip.left, clip.top, clip.width, clip.height);
        ctx.clip();
      }

      const accent = getComputedStyle(document.documentElement)
        .getPropertyValue('--accent').trim() || '#4f6ef7';
      const dots: Array<[number, number, number]> = [];
      for (const p of trail) {
        const age = (now - p.born) / LIFE;
        if (age >= 1) continue;
        const alpha = Math.pow(1 - age, 1.4) * 0.85;
        if (alpha < 0.02) continue;
        for (let off = 1; off < p.height - 0.5; off += 3) dots.push([p.x, p.y + off, alpha]);
      }
      ctx.fillStyle = accent;
      // 两层:柔光 halo + 清晰核心,按 alpha 分桶批量绘制
      for (const pass of [{ r: 2.4, s: 0.3 }, { r: 1.05, s: 1 }]) {
        const buckets = new Map<number, Path2D>();
        for (const [x, y, a] of dots) {
          const alpha = a * pass.s;
          if (alpha < 0.02) continue;
          const level = Math.min(10, Math.max(1, Math.round(alpha * 10)));
          let path = buckets.get(level);
          if (!path) { path = new Path2D(); buckets.set(level, path); }
          path.moveTo(x + pass.r, y);
          path.arc(x, y, pass.r, 0, Math.PI * 2);
        }
        for (const [level, path] of buckets) {
          ctx.globalAlpha = level / 10;
          ctx.fill(path);
        }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      frame = requestAnimationFrame(paint);
    };

    const wake = () => { if (!stopped && frame === 0) frame = requestAnimationFrame(paint); };
    const onActivity = () => sample();
    document.addEventListener('selectionchange', onActivity);
    document.addEventListener('input', onActivity, true);
    document.addEventListener('beforeinput', onActivity, true);
    document.addEventListener('compositionupdate', onActivity, true);
    document.addEventListener('keyup', onActivity, true);
    document.addEventListener('click', onActivity, true);
    window.addEventListener('resize', wake);

    return () => {
      stopped = true;
      document.removeEventListener('selectionchange', onActivity);
      document.removeEventListener('input', onActivity, true);
      document.removeEventListener('beforeinput', onActivity, true);
      document.removeEventListener('compositionupdate', onActivity, true);
      document.removeEventListener('keyup', onActivity, true);
      document.removeEventListener('click', onActivity, true);
      window.removeEventListener('resize', wake);
      if (frame) cancelAnimationFrame(frame);
      mirror?.remove();
    };
  }, []);

  return <canvas ref={canvasRef} className={styles.caretTrail} aria-hidden="true" />;
}
