import * as THREE from 'three';

// 拍脸 → 小人：拍照/选照片 → AI 找脸 → 手动微调 → 卡通滤镜 → 贴到娃娃脸上
// 全部在本机处理，照片不会上传到任何地方。

const KEY = 'miniworld-face';
const BASE = import.meta.env.BASE_URL;
const OUT = 256; // 脸部贴图尺寸
const VIEW = 300; // 编辑框尺寸

// ---------- 存档 ----------
export function loadSavedFace() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}
function storeFace(f) {
  try {
    if (f) localStorage.setItem(KEY, JSON.stringify(f));
    else localStorage.removeItem(KEY);
  } catch {}
}
export async function faceTexture(dataUrl) {
  const tex = await new THREE.TextureLoader().loadAsync(dataUrl);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- AI 找脸（MediaPipe，第一次用时才加载） ----------
let detectorP = null;
function getDetector() {
  detectorP ??= (async () => {
    const { FilesetResolver, FaceDetector } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks(BASE + 'mediapipe-wasm');
    return FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: BASE + 'models/blaze_face_short_range.tflite' },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.5,
    });
  })().catch((e) => { detectorP = null; throw e; });
  return detectorP;
}

// ---------- 图像处理 ----------
const newCanvas = (w, h = w) => Object.assign(document.createElement('canvas'), { width: w, height: h });

function sampleSkin(g, size) {
  let r = 0, gr = 0, b = 0, n = 0;
  for (const [fx, fy] of [[0.32, 0.6], [0.68, 0.6], [0.5, 0.32]]) {
    const s = Math.round(size * 0.06);
    const d = g.getImageData(Math.round(size * fx - s / 2), Math.round(size * fy - s / 2), s, s).data;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; n++; }
  }
  const hex = (v) => Math.round(v / n).toString(16).padStart(2, '0');
  return '#' + hex(r) + hex(gr) + hex(b);
}

/** 卡通滤镜：提高饱和度和对比度 + 色阶分层（像手绘上色） */
function cartoonize(g, size) {
  const img = g.getImageData(0, 0, size, size);
  const d = img.data;
  const levels = 6;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], gg = d[i + 1], b = d[i + 2];
    const l = 0.299 * r + 0.587 * gg + 0.114 * b;
    r = l + (r - l) * 1.4; gg = l + (gg - l) * 1.4; b = l + (b - l) * 1.4;
    r = (r - 128) * 1.12 + 136; gg = (gg - 128) * 1.12 + 136; b = (b - 128) * 1.12 + 136;
    const q = (v) => (Math.round((v / 255) * levels) / levels) * 255;
    d[i] = Math.max(0, Math.min(255, r * 0.45 + q(r) * 0.55));
    d[i + 1] = Math.max(0, Math.min(255, gg * 0.45 + q(gg) * 0.55));
    d[i + 2] = Math.max(0, Math.min(255, b * 0.45 + q(b) * 0.55));
  }
  g.putImageData(img, 0, 0);
}

/** 从原图裁出脸，返回 { canvas, skin } */
function makeFace(src, crop, toonOn, size = OUT) {
  const c = newCanvas(size);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, crop.cx - crop.s / 2, crop.cy - crop.s / 2, crop.s, crop.s, 0, 0, size, size);
  const skin = sampleSkin(g, size);
  if (toonOn) cartoonize(g, size);
  // 椭圆形柔边，让脸的边缘融进娃娃的肤色
  const m = newCanvas(size);
  const mg = m.getContext('2d');
  mg.translate(size / 2, size / 2);
  mg.scale(0.82, 1);
  const grad = mg.createRadialGradient(0, 0, size * 0.34, 0, 0, size * 0.45);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  mg.fillStyle = grad;
  mg.fillRect(-size, -size, size * 2, size * 2);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(m, 0, 0);
  const out = newCanvas(size);
  const og = out.getContext('2d');
  og.fillStyle = skin;
  og.fillRect(0, 0, size, size);
  og.drawImage(c, 0, 0);
  return { canvas: out, skin };
}

// ---------- 编辑界面 ----------
const $ = (id) => document.getElementById(id);

export function openFaceEditor(onDone) {
  const root = $('face');
  const view = $('face-editor');
  const vg = view.getContext('2d');
  const video = $('face-video');
  const zoom = $('face-zoom');
  const toonBox = $('face-toon');
  let src = null, crop = null, baseSize = 1, stream = null;

  const status = (t) => ($('face-status').textContent = t);
  const setMode = (m) => {
    // m: empty | camera | edit
    $('face-empty').hidden = m !== 'empty';
    video.hidden = m !== 'camera';
    view.hidden = m !== 'edit';
    $('face-snap').hidden = m !== 'camera';
    $('face-cam').hidden = m === 'camera';
    $('face-zoom-row').style.visibility = m === 'edit' ? 'visible' : 'hidden';
    $('face-ok').disabled = m !== 'edit';
  };

  const stopCam = () => {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  };

  const render = () => {
    if (!src) return;
    const { canvas } = makeFace(src, crop, toonBox.checked, VIEW);
    vg.clearRect(0, 0, VIEW, VIEW);
    vg.drawImage(canvas, 0, 0);
    // 对齐提示框
    vg.save();
    vg.strokeStyle = 'rgba(255,255,255,0.9)';
    vg.setLineDash([8, 6]);
    vg.lineWidth = 3;
    vg.beginPath();
    vg.ellipse(VIEW / 2, VIEW / 2, VIEW * 0.36 * 0.82, VIEW * 0.4, 0, 0, Math.PI * 2);
    vg.stroke();
    vg.restore();
  };

  async function loadSource(el, w, h, mirror = false) {
    // 缩小大照片，处理更快
    const k = Math.min(1, 900 / Math.max(w, h));
    src = newCanvas(Math.round(w * k), Math.round(h * k));
    const sg = src.getContext('2d');
    if (mirror) { sg.translate(src.width, 0); sg.scale(-1, 1); }
    sg.drawImage(el, 0, 0, src.width, src.height);
    crop = { cx: src.width / 2, cy: src.height / 2, s: Math.min(src.width, src.height) * 0.7 };
    baseSize = crop.s;
    zoom.value = 1;
    setMode('edit');
    render();
    status('🤖 AI 正在找你的脸…');
    try {
      const det = await getDetector();
      const found = det.detect(src).detections;
      if (found.length) {
        const bb = found.reduce((a, b) => (b.boundingBox.width > a.boundingBox.width ? b : a)).boundingBox;
        crop = { cx: bb.originX + bb.width / 2, cy: bb.originY + bb.height * 0.45, s: Math.max(bb.width, bb.height) * 1.35 };
        baseSize = crop.s;
        status('✅ 找到你的脸了！可以拖动和缩放来微调');
      } else {
        status('😅 没找到脸，请拖动照片把脸放进虚线框里');
      }
    } catch (e) {
      console.warn('Face detector failed', e);
      status('AI 暂时用不了，请手动拖动把脸放进虚线框里');
    }
    render();
  }

  // 打开相机
  $('face-cam').onclick = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false });
      video.srcObject = stream;
      await video.play();
      setMode('camera');
      status('把脸放在中间，按「拍照」');
    } catch (e) {
      console.warn(e);
      status(location.protocol !== 'https:' && location.hostname !== 'localhost'
        ? '手机要用 https 网址才能开相机，也可以用「选择照片」'
        : '打不开相机，请允许相机权限，或改用「选择照片」');
    }
  };
  $('face-snap').onclick = () => {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w) return;
    const snap = newCanvas(w, h);
    snap.getContext('2d').drawImage(video, 0, 0);
    stopCam();
    loadSource(snap, w, h, true);
  };
  // 选照片（手机上也可以直接选「拍照」）
  $('face-file').onchange = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const img = new Image();
    img.onload = () => { loadSource(img, img.naturalWidth, img.naturalHeight); URL.revokeObjectURL(img.src); };
    img.src = URL.createObjectURL(f);
  };

  // 拖动移动、滚轮/滑杆缩放
  let drag = null;
  view.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY }; view.setPointerCapture(e.pointerId); };
  view.onpointermove = (e) => {
    if (!drag) return;
    const k = crop.s / view.getBoundingClientRect().width;
    crop.cx -= (e.clientX - drag.x) * k;
    crop.cy -= (e.clientY - drag.y) * k;
    drag = { x: e.clientX, y: e.clientY };
    render();
  };
  view.onpointerup = view.onpointercancel = () => (drag = null);
  view.onwheel = (e) => {
    e.preventDefault();
    zoom.value = Math.min(2.5, Math.max(0.4, +zoom.value * (e.deltaY > 0 ? 0.92 : 1.08)));
    zoom.oninput();
  };
  zoom.oninput = () => { if (crop) { crop.s = baseSize / +zoom.value; render(); } };
  toonBox.onchange = render;

  const close = () => { stopCam(); root.style.display = 'none'; };
  $('face-cancel').onclick = close;
  $('face-reset').onclick = () => { storeFace(null); close(); onDone(null); };
  $('face-ok').onclick = () => {
    if (!src) return;
    const { canvas, skin } = makeFace(src, crop, toonBox.checked, OUT);
    const face = { img: canvas.toDataURL('image/jpeg', 0.88), skin };
    storeFace(face);
    close();
    onDone(face);
  };

  src = null;
  setMode('empty');
  status('');
  root.style.display = 'flex';
  getDetector().catch(() => {}); // 提前加载 AI 模型

  // 方便测试
  window.__face = { loadSource };
}
