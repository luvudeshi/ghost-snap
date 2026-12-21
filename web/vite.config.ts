import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  // Relative base so the static build works from any path (GitHub Pages, Vercel, file server).
  base: './',
  build: { chunkSizeWarningLimit: 2500, target: 'es2022' },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'] },
})
