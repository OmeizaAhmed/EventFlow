import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { EVENTFLOW_API_TARGET } = loadEnv(mode, process.cwd(), 'EVENTFLOW_')
  const target = EVENTFLOW_API_TARGET || 'https://localhost:7056'
  const proxy = {
    '/api': {
      target,
      changeOrigin: true,
      // Only localhost uses the ASP.NET Core development certificate.
      secure: new URL(target).hostname !== 'localhost',
    },
  }
  return {
    plugins: [react(), tailwindcss()],
    server: { port: 5173, strictPort: true, proxy },
    preview: { port: 4173, strictPort: true, proxy },
  }
})
