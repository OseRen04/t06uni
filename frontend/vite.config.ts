import { defineConfig } from 'vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const hosted = process.env.VERCEL === '1' || process.env.CAMPUS_HOSTED === '1'
const frontendRoot = fileURLToPath(new URL('.', import.meta.url))

function figmaAssetResolver() {
  return {
    name: 'figma-asset-resolver',
    resolveId(id) {
      if (id.startsWith('figma:asset/')) {
        const filename = id.replace('figma:asset/', '')
        return path.resolve(frontendRoot, 'src/assets', filename)
      }
    },
  }
}

function apiProxyForMode(mode: string) {
  const apiTarget = mode === 'production-data' ? 'https://t06uni.vercel.app' : 'http://localhost:8787'
  const proxy = { target: apiTarget, changeOrigin: true }
  return { '/api': proxy, '/healthz': proxy }
}

export default defineConfig(({ mode }) => ({
  root: frontendRoot,
  define: {
    __CAMPUS_HOSTED__: hosted,
  },
  plugins: [
    figmaAssetResolver(),
    // The React and Tailwind plugins are both required for Make, even if
    // Tailwind is not being actively used – do not remove them
    react(),
    tailwindcss(),
    VitePWA({
      includeAssets: ['icons/apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'キャンパス授業ナビ',
        short_name: '授業ナビ',
        lang: 'ja',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#1967D2',
        background_color: '#ffffff',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['*.{html,js}', 'assets/**/*'],
        // 公開版は旧タブが開いていても更新し、次の画面読み込みで新しい検索を使う。
        skipWaiting: hosted,
        clientsClaim: true,
        navigateFallbackDenylist: [/^\/(?:api|healthz)(?:[/?]|$)/],
      },
    }),
  ],
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(frontendRoot, 'src'),
    },
  },

  server: {
    proxy: apiProxyForMode(mode),
  },

  // File types to support raw imports. Never add .css, .tsx, or .ts files to this.
  assetsInclude: ['**/*.svg', '**/*.csv'],
}))
