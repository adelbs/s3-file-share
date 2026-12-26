import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// O proxy mantém tudo na mesma origem, como o CloudFront faz em produção
const proxy = { '/api': 'http://127.0.0.1:3021', '/dev-files': 'http://127.0.0.1:3021' }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5183, strictPort: true, proxy },
})
