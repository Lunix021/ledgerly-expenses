import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      input: { app: 'index.html', notifications: 'notifications-sw.js' },
      output: {
        entryFileNames: chunk => chunk.name === 'notifications'
          ? 'notifications-sw.js' : 'assets/[name]-[hash].js'
      }
    }
  }
});
