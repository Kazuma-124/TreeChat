import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 渲染进程（React）构建配置。
// base 用相对路径，便于 electron-builder 把构建产物打进 asar 后以 file:// 加载。
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
  },
});
