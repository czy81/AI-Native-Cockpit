import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    // 开发时把 /api 转给本机后台（npm run server，端口 8787）；后台没开时网页自动进入演示模式
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
});
