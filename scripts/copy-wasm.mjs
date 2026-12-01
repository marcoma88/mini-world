// 把 MediaPipe 的 wasm 文件复制到 public/，让游戏离线也能用 AI 找脸、认物件
// 只复制游戏实际用到的版本（vision_wasm_internal），另一个 module 版本用不到，省 15MB
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
const src = 'node_modules/@mediapipe/tasks-vision/wasm';
const dst = 'public/mediapipe-wasm';
rmSync(dst, { recursive: true, force: true });
mkdirSync(dst, { recursive: true });
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) copyFileSync(`${src}/${f}`, `${dst}/${f}`);
console.log('MediaPipe wasm copied to public/mediapipe-wasm');
