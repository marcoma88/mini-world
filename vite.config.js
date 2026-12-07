import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { VitePWA } from 'vite-plugin-pwa';

// host: true 让同一 Wi-Fi 下的手机也能打开测试
// npm run dev:phone 会开启 HTTPS（手机浏览器要 HTTPS 才能用相机）
// base: './' 让游戏放在任何网址路径下都能运行（Netlify、GitHub Pages 都可以）
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    ...(mode === 'phone' ? [basicSsl()] : []),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/favicon-64.png', 'icons/apple-touch-icon.png'],
      manifest: {
        name: '迷你世界 Mini World',
        short_name: '迷你世界',
        description: '把自己变成小人，在巨大的世界里打虫子冒险！',
        lang: 'zh',
        start_url: './',
        scope: './',
        display: 'fullscreen',
        display_override: ['fullscreen', 'standalone'],
        orientation: 'any',
        theme_color: '#f6e3c4',
        background_color: '#f6e3c4',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 游戏本体：安装时就全部存起来，离线也能玩
        globPatterns: ['**/*.{js,css,html,png,glb}'],
        globIgnores: ['mediapipe-wasm/**'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // AI 模型和程序比较大（约 20MB）：第一次用到时才下载，之后存起来离线可用
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /\/(models|mediapipe-wasm)\//.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'ai-models', expiration: { maxEntries: 12 } },
          },
        ],
      },
    }),
  ],
  server: { host: true, port: 5173 },
}));
