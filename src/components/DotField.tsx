import { useEffect, useRef } from 'react';
import styles from '../styles/app.module.css';

interface Props {
  /** 点距(px),deepclear 用 4px 栅格、大背景用 18px */
  pitch?: number;
  /** 点半径 */
  radius?: number;
  /** 静态点颜色 rgba 前缀,如 '120,130,150' */
  ink?: string;
  /** 静态透明度 */
  alpha?: number;
  /** 是否呼吸(整片点缓慢明灭) */
  breathe?: boolean;
  /** 鼠标涟漪 */
  ripple?: boolean;
  /** 打字/思考时中央显示的点阵字(用 background-clip:text 做不到 canvas 内,这里用 DOM 叠加) */
  className?: string;
}

interface Ripple { x: number; y: number; at: number }

/** 点阵坐标生成(纯函数,便于单测):按 pitch 栅格铺满 w×h,含边界补一格。 */
export function dotPositions(w: number, h: number, pitch: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let y = 0; y < h + pitch; y += pitch) {
    for (let x = 0; x < w + pitch; x += pitch) out.push([x, y]);
  }
  return out;
}

/**
 * 点阵场:按 pitch 栅格铺点,整片缓慢呼吸,鼠标经过留涟漪。
 * 移植 deepclear-ui 的 attachMascot 里"faint dot field"与 ripple 的几何:
 * 4px 栅格对齐、monotonic 时钟、DPR 适配、prefers-reduced-motion 尊重。
 */
export function DotField({
  pitch = 18,
  radius = 0.9,
  ink = '120, 130, 150',
  alpha = 0.1,
  breathe = true,
  ripple = true,
  className,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let w = 1, h = 1, dpr = 1;
    let frame = 0;
    let last = 0;
    let disposed = false;
    const ripples: Ripple[] = [];
    let lastRipple = 0;

    const measure = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    };

    const onMove = (e: PointerEvent) => {
      if (!ripple || motion.matches) return;
      const rect = canvas.getBoundingClientRect();
      const now = performance.now();
      if (now - lastRipple < 90) return;
      lastRipple = now;
      ripples.push({ x: e.clientX - rect.left, y: e.clientY - rect.top, at: now });
      if (ripples.length > 8) ripples.shift();
    };

    const paint = (now: number) => {
      frame = 0;
      if (disposed || document.hidden) return;
      const interval = 1000 / 16 - 1; // 16fps,和 deepclear 的慢闪一致
      if (!motion.matches && now - last < interval) {
        frame = requestAnimationFrame(paint);
        return;
      }
      last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // 呼吸:整片 alpha 在 0.7~1.15 之间缓慢起伏
      const breath = breathe && !motion.matches
        ? 0.9 + 0.25 * Math.sin(now / 1800)
        : 1;
      ctx.fillStyle = `rgba(${ink}, ${alpha * breath})`;
      for (const [x, y] of dotPositions(w, h, pitch)) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // 涟漪:鼠标经过处的点被点亮,随时间淡出
      if (ripples.length) {
        const live = ripples.filter((r) => now - r.at < 700);
        while (ripples.length && now - ripples[0].at >= 700) ripples.shift();
        for (const r of live) {
          const t = (now - r.at) / 700;
          const reach = 60 * t + 8;
          const strength = Math.pow(1 - t, 1.35) * 0.5;
          ctx.fillStyle = `rgba(122, 170, 255, ${strength})`;
          for (let y = Math.max(0, r.y - reach); y < Math.min(h, r.y + reach); y += pitch) {
            for (let x = Math.max(0, r.x - reach); x < Math.min(w, r.x + reach); x += pitch) {
              const d = Math.hypot(x - r.x, y - r.y);
              if (d <= reach) {
                ctx.beginPath();
                ctx.arc(x, y, radius * 1.2, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }
        }
      }

      if (!motion.matches) frame = requestAnimationFrame(paint);
    };

    measure();
    const ro = new ResizeObserver(() => { measure(); if (motion.matches) paint(performance.now()); });
    ro.observe(canvas);
    window.addEventListener('pointermove', onMove, { passive: true });
    const onVis = () => { if (document.hidden) cancelAnimationFrame(frame); else requestAnimationFrame(paint); };
    document.addEventListener('visibilitychange', onVis);
    requestAnimationFrame(paint);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [pitch, radius, ink, alpha, breathe, ripple]);

  return <canvas ref={canvasRef} className={`${styles.dotField} ${className ?? ''}`} aria-hidden="true" />;
}
