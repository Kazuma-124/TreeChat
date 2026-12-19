import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './', // Electron 从 file:// 加载
  server: { port: 5173, host: '127.0.0.1' },
});
