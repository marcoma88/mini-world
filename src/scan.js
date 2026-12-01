import { LABELS, SKIP, labelZh, savePhotoLevel } from './photoLevel.js';

// 拍环境 → AI 认出物件 → 点选要用的物件 → 生成关卡
// 全部在本机处理，照片不会上传。

const BASE = import.meta.env.BASE_URL;
const $ = (id) => document.getElementById(id);
const newCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

let detectorP = null;
function getDetector() {
  detectorP ??= (async () => {
    const { FilesetResolver, ObjectDetector } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks(BASE + 'mediapipe-wasm');
    return ObjectDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: BASE + 'models/efficientdet_lite0.tflite' },
      runningMode: 'IMAGE',
      scoreThreshold: 0.25,
      maxResults: 20,
      categoryDenylist: [...SKIP],
    });
  })().catch((e) => { detectorP = null; throw e; });
  return detectorP;
}

function avgColor(g, x, y, w, h) {
  const d = g.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data;
  let r = 0, gg = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
  const hex = (v) => Math.round(v / n).toString(16).padStart(2, '0');
  return '#' + hex(r) + hex(gg) + hex(b);
}

export function openScanner() {
  const root = $('scan');
  const view = $('scan-view');
  const video = $('scan-video');
  let src = null, objects = [], stream = null;

  const status = (t) => ($('scan-status').textContent = t);
  const setMode = (m) => {
    $('scan-empty').hidden = m !== 'empty';
    video.hidden = m !== 'camera';
    view.hidden = m !== 'edit';
    $('scan-snap').hidden = m !== 'camera';
    $('scan-cam').hidden = m === 'camera';
    $('scan-ok').disabled = m !== 'edit';
  };
  const stopCam = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };

  const render = () => {
    const g = view.getContext('2d');
    view.width = src.width;
    view.height = src.height;
    g.drawImage(src, 0, 0);
    const lw = Math.max(2, src.width / 200);
    g.font = `bold ${Math.round(src.width / 28)}px sans-serif`;
    for (const o of objects) {
      g.lineWidth = lw * (o.on ? 1.5 : 1);
      g.setLineDash(o.on ? [] : [lw * 3, lw * 3]);
      g.strokeStyle = o.on ? '#ffe14a' : 'rgba(255,255,255,0.7)';
      g.strokeRect(o.x, o.y, o.w, o.h);
      const text = `${o.on ? '✓ ' : ''}${labelZh(o.label)}`;
      const tw = g.measureText(text).width + 12;
      const th = src.width / 22;
      g.fillStyle = o.on ? '#ffe14a' : 'rgba(0,0,0,0.5)';
      g.fillRect(o.x, Math.max(0, o.y - th), tw, th);
      g.fillStyle = o.on ? '#3a2414' : '#fff';
      g.fillText(text, o.x + 6, Math.max(th, o.y) - th * 0.25);
    }
    const on = objects.filter((o) => o.on).length;
    $('scan-list').innerHTML = objects.length
      ? objects.map((o, i) => `<button class="chip ${o.on ? 'on' : ''}" data-i="${i}">${o.on ? '✓' : '＋'} ${labelZh(o.label)}</button>`).join('')
      : '';
    $('scan-ok').textContent = on ? `生成关卡（${on} 个物件）` : '生成关卡';
  };

  async function loadSource(el, w, h) {
    const k = Math.min(1, 800 / Math.max(w, h));
    src = newCanvas(Math.round(w * k), Math.round(h * k));
    const sg = src.getContext('2d', { willReadFrequently: true });
    sg.drawImage(el, 0, 0, src.width, src.height);
    objects = [];
    setMode('edit');
    render();
    status('🤖 AI 正在认出照片里的东西…');
    try {
      const det = await getDetector();
      const found = det.detect(src).detections;
      objects = found
        .map((d) => {
          const c = d.categories[0], b = d.boundingBox;
          return {
            label: c.categoryName, score: c.score,
            x: b.originX, y: b.originY, w: b.width, h: b.height,
            color: avgColor(sg, b.originX + b.width * 0.25, b.originY + b.height * 0.25, b.width * 0.5, b.height * 0.5),
            on: true,
          };
        })
        .filter((o) => !SKIP.has(o.label) && o.w > 8 && o.h > 8);
      // 只保留认识的物件（其他会变成普通方块）
      for (const o of objects) if (!LABELS[o.label]) o.on = o.score > 0.5;
      status(objects.length
        ? `✅ 认出 ${objects.length} 个东西！点框或下面的按钮可以选/不选`
        : '😅 没认出东西，可以换一张，或直接生成（会放默认物件）');
    } catch (e) {
      console.warn('Object detector failed', e);
      status('AI 暂时用不了，会用默认物件生成关卡');
    }
    render();
  }

  $('scan-cam').onclick = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      video.srcObject = stream;
      await video.play();
      setMode('camera');
      status('对准桌面或房间，按「拍照」');
    } catch (e) {
      console.warn(e);
      status(location.protocol !== 'https:' && location.hostname !== 'localhost'
        ? '手机要用 https 网址才能开相机，也可以用「选择照片」'
        : '打不开相机，请允许相机权限，或改用「选择照片」');
    }
  };
  $('scan-snap').onclick = () => {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w) return;
    const snap = newCanvas(w, h);
    snap.getContext('2d').drawImage(video, 0, 0);
    stopCam();
    loadSource(snap, w, h);
  };
  $('scan-file').onchange = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const img = new Image();
    img.onload = () => { loadSource(img, img.naturalWidth, img.naturalHeight); URL.revokeObjectURL(img.src); };
    img.src = URL.createObjectURL(f);
  };

  // 点照片上的框 / 下面的按钮来切换
  view.onclick = (e) => {
    const r = view.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * src.width, y = ((e.clientY - r.top) / r.height) * src.height;
    const hit = objects.filter((o) => x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    if (hit) { hit.on = !hit.on; render(); }
  };
  $('scan-list').onclick = (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    objects[+b.dataset.i].on = !objects[+b.dataset.i].on;
    render();
  };

  const close = () => { stopCam(); root.style.display = 'none'; };
  $('scan-cancel').onclick = close;
  $('scan-ok').onclick = () => {
    if (!src) return;
    const W = src.width, H = src.height;
    let use = objects.filter((o) => o.on);
    if (!use.length) {
      // 没认出东西：放几个默认物件
      use = ['book', 'cup', 'cell phone', 'bottle'].map((label, i) => ({
        label, score: 0.5, x: W * (0.1 + i * 0.22), y: H * (0.3 + (i % 2) * 0.25), w: W * 0.16, h: H * 0.18,
        color: ['#e2574c', '#ffffff', '#2b2b35', '#7ac8e8'][i], on: true,
      }));
    }
    const g = src.getContext('2d', { willReadFrequently: true });
    const data = {
      photo: src.toDataURL('image/jpeg', 0.8),
      W, H,
      floor: avgColor(g, 0, H * 0.75, W, H * 0.25),
      objects: use.map(({ label, score, x, y, w, h, color }) => ({ label, score, x, y, w, h, color })),
      seed: (Date.now() % 1e9) | 0,
    };
    try {
      savePhotoLevel(data);
    } catch {
      status('储存空间不够，请换一张小一点的照片');
      return;
    }
    localStorage.setItem('miniworld-level', 'photo');
    close();
    location.reload();
  };

  src = null;
  objects = [];
  setMode('empty');
  status('');
  root.style.display = 'flex';
  getDetector().catch(() => {});

  window.__scan = { loadSource }; // 方便测试
}
