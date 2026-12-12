import { useEffect, useRef } from 'react';
import { GIRL_COLS, GIRL_ROWS, GIRL_GRID } from '../data/girlGrid';
import styles from '../styles/app.module.css';

interface Dot { u: number; v: number; a: number; phase: number; speed: number }

const TAU = Math.PI * 2;
const ASSEMBLY_MS = 1100;

/** 十六进制网格 → 点阵(每点独立闪烁相位/速度,避免整片同步闪) */
function decodeGrid(): Dot[] {
  const dots: Dot[] = [];
  for (let i = 0; i < GIRL_GRID.length; i++) {
    const row = GIRL_GRID[i];
    for (let col = 0; col < row.length; col++) {
      const weight = parseInt(row[col], 16);
      if (!(weight > 0)) continue;
      dots.push({
        u: (col + 0.5) / GIRL_COLS,
        v: (i + 0.5) / GIRL_ROWS,
        a: weight / 15,
        phase: Math.random() * TAU,
        speed: 0.5 + Math.random() * 0.8,
      });
    }
  }
  return dots;
}

/**
 * 肖像点阵画布 — 移植 deepclear-ui attachMascot 的核心:
 * 点阵女孩 + 呼吸闪烁 + 快速显现动画。文字点阵(deepseek/harness)用 DOM 点阵字代替。
 */
export function MascotCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dots = decodeGrid();
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let w = 1, h = 1, dpr = 1;
    let frame = 0, last = 0, started = 0;
    let disposed = false;

    const measure = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    };

    const paint = (now: number) => {
      frame = 0;
      if (disposed || document.hidden) return;
      if (!started) started = now;
      const elapsed = now - started;
      const interval = 1000 / 30 - 1;
      if (!motion.matches && now - last < interval) { frame = requestAnimationFrame(paint); return; }
      last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // 布局:肖像占画面右侧,文字在左侧(对应 deepclear 的 wordmark + portrait 组合)
      const dark = document.documentElement.dataset.theme !== 'light';
      const ink = dark ? '236, 238, 242' : '102, 108, 120';
      // 让肖像尽可能填满 canvas:宽取满,高按纵横比,再以高为限反算宽(不超出 canvas)
      const aspect = GIRL_COLS / GIRL_ROWS;
      let portraitW = w * 0.98;
      let portraitH = portraitW / aspect;
      if (portraitH > h * 0.98) { portraitH = h * 0.98; portraitW = portraitH * aspect; }
      const originX = (w - portraitW) / 2;
      const originY = (h - portraitH) / 2;
      const pitch = portraitW / GIRL_COLS;
      const radius = Math.max(0.6, pitch * 0.34);
      const reveal = motion.matches ? 1 : Math.min(1, elapsed / ASSEMBLY_MS);
      const time = motion.matches ? 0 : elapsed / 1000;

      // 按 alpha 分桶批量绘制,减少 fillStyle 切换(deepclear 的性能技巧)
      const buckets = new Map<number, Path2D>();
      for (const d of dots) {
        const twinkle = 0.82 + 0.18 * Math.sin(time * d.speed + d.phase);
        const appear = Math.min(1, Math.max(0, reveal * 1.4 - d.v * 0.4));
        const alpha = d.a * twinkle * appear;
        if (alpha < 0.04) continue;
        const level = Math.min(12, Math.max(1, Math.round(alpha * 12)));
        let path = buckets.get(level);
        if (!path) { path = new Path2D(); buckets.set(level, path); }
        const x = originX + d.u * portraitW;
        const y = originY + d.v * portraitH;
        path.moveTo(x + radius, y);
        path.arc(x, y, radius, 0, TAU);
      }
      ctx.fillStyle = `rgb(${ink})`;
      for (const [level, path] of buckets) {
        ctx.globalAlpha = level / 12;
        ctx.fill(path);
      }
      ctx.globalAlpha = 1;

      if (!motion.matches && reveal < 1) frame = requestAnimationFrame(paint);
      else if (!motion.matches) {
        // 显现结束后仍低频呼吸(每 1.2s 一帧即可)
        setTimeout(() => { if (!disposed) frame = requestAnimationFrame(paint); }, 1200);
      }
    };

    measure();
    const ro = new ResizeObserver(() => { measure(); paint(performance.now()); });
    ro.observe(canvas);
    frame = requestAnimationFrame(paint);
    const onVis = () => { if (!document.hidden && !frame) frame = requestAnimationFrame(paint); };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  return (
    <div className={styles.mascotWrap} aria-hidden="true">
      <div className={styles.mascotText}>
        <span className={styles.mascotLine}>deepseek</span>
        <span className={`${styles.mascotLine} ${styles.mascotLineAccent}`}>harness</span>
      </div>
      <canvas ref={canvasRef} className={styles.mascotCanvas} />
    </div>
  );
}
