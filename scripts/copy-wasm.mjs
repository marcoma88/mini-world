// 把 MediaPipe 的 wasm 文件复制到 public/，让游戏离线也能用 AI 找脸
import { cpSync, mkdirSync } from 'node:fs';
mkdirSync('public/mediapipe-wasm', { recursive: true });
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/mediapipe-wasm', { recursive: true });
console.log('MediaPipe wasm copied to public/mediapipe-wasm');
