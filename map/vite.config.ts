import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('maplibre-gl') || id.includes('react-map-gl')) {
            return 'maplibre-vendor';
          }
        }
      }
    }
  },
  server: {
    host: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/admin': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/xu-ly': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/phe-duyet': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/tiles': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/ws': {
        target: 'http://localhost:3001',
        ws: true,
        changeOrigin: true
      }
    }
  },
  preview: {
    host: true,
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/admin': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/xu-ly': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/phe-duyet': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/tiles': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/ws': {
        target: 'http://localhost:3001',
        ws: true,
        changeOrigin: true
      }
    }
  }
})
