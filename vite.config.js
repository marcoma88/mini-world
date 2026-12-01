import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// host: true 让同一 Wi-Fi 下的手机也能打开测试
// npm run dev:phone 会开启 HTTPS（手机浏览器要 HTTPS 才能用相机）
export default defineConfig(({ mode }) => ({
  plugins: mode === 'phone' ? [basicSsl()] : [],
  server: { host: true, port: 5173 },
}));
