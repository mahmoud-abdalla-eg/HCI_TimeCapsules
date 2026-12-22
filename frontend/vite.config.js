import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const backend = fileURLToPath(new URL('../backend/', import.meta.url));

export default defineConfig(({ mode }) => {
  const { PORT = '4000' } = loadEnv(mode, backend, '');
  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      strictPort: true,
      proxy: { '/api': { target: 'http://127.0.0.1:' + PORT, changeOrigin: false } },
    },
  };
});
