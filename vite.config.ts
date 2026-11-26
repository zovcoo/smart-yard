import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 资源用相对路径，打包结果放在任意子路径下都能打开（如 https://用户名.github.io/smart-yard/）
  base: './',
  server: { port: 5173, host: '127.0.0.1' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
