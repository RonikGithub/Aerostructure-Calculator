import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Static single-page app. Relative base so the build can be hosted from any
// sub-path (GitHub Pages, a university server, a local folder).
export default defineConfig({
  plugins: [react()],
  base: './',
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
