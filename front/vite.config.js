import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // A API só aceita a origem http://localhost:5173: em outra porta tudo daria 403.
    strictPort: true,
    proxy: { '/api': { target: 'http://localhost:3333', changeOrigin: false } },
  },
})
