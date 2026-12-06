import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Kūrimo režime /api užklausos nukreipiamos į backend (localhost:4000)
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:4000' },
  },
});
