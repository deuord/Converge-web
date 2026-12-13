import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    // dev 代理:前端 /api 请求转发到 Converge 后端。
    // 必须写 127.0.0.1 而不是 localhost:此机 localhost 先解析到 IPv6 ::1,
    // 而 ::1:8000 被另一个 Caddy 占用(返回空 body),导致 health 误报"后端不可达";
    // uvicorn 实际只监听 127.0.0.1:8000。
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
  test: {
    environment: 'node',
    // .tsx 单独列出:组件渲染用例要写 JSX,esbuild 只对 .tsx 开 JSX 语法
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
});
