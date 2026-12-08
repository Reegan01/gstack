import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// `vite build` makes the standalone page; `vite build --mode lib` makes the embeddable package in dist-lib/.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  build:
    mode === 'lib'
      ? {
          outDir: 'dist-lib',
          lib: { entry: path.resolve(__dirname, 'src/embed.tsx'), formats: ['es'], fileName: 'pricing-studio', cssFileName: 'style' },
          rollupOptions: { external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'] },
        }
      : undefined,
}))
