import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      // dev-time proxies to your Express server on 3000
      '/api': 'http://localhost:3000',
      '/health': 'http://localhost:3000',
      '/test': 'http://localhost:3000'
    }
  }
});
