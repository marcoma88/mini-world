import * as THREE from 'three';
import { part, toon } from './toon.js';
import { addBox, addCyl, groundHeightAt, blockedAt, colliders } from './physics.js';
import { buildRoom } from './world.js';

// 用照片生成关卡：照片里认出的每个物件，变成桌面上一个巨大的卡通物件。
// 照片左右 → 桌面左右；照片越下方的物件 → 离出生点越近。

const KEY = 'miniworld-photo-level';

export function loadPhotoLevel() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}
export function savePhotoLevel(data) {
  localStorage.setItem(KEY, JSON.stringify(data));
}

// COCO 物件名称 → 中文 + 要生成的卡通物件种类
export const LABELS = {
  cup: ['杯子', 'mug'], 'wine glass': ['酒杯', 'mug'], bowl: ['碗', 'bowl'],
  bottle: ['瓶子', 'bottle'], vase: ['花瓶', 'bottle'],
  book: ['书', 'book'], 'cell phone': ['手机', 'phone'], remote: ['遥控器', 'phone'],
  laptop: ['笔记本电脑', 'laptop'], keyboard: ['键盘', 'keyboard'], mouse: ['鼠标', 'mouse'],
  tv: ['电视/屏幕', 'screen'], clock: ['时钟', 'clock'],
  chair: ['椅子', 'furniture'], couch: ['沙发', 'furniture'], bed: ['床', 'furniture'],
  'dining table': ['桌子', 'furniture'], bench: ['长椅', 'furniture'], toilet: ['马桶', 'furniture'],
  'potted plant': ['盆栽', 'plant'],
  scissors: ['剪刀', 'stick'], knife: ['刀', 'stick'], fork: ['叉子', 'stick'], spoon: ['汤匙', 'stick'],
  toothbrush: ['牙刷', 'stick'], umbrella: ['雨伞', 'stick'], 'baseball bat': ['球棒', 'stick'],
  'sports ball': ['球', 'ball'], apple: ['苹果', 'ball'], orange: ['橙子', 'ball'], donut: ['甜甜圈', 'ball'],
  cake: ['蛋糕', 'ball'], banana: ['香蕉', 'ball'], sandwich: ['三明治', 'ball'], pizza: ['披萨', 'ball'],
  'teddy bear': ['泰迪熊', 'ball'], backpack: ['背包', 'box'], handbag: ['手提包', 'box'], suitcase: ['行李箱', 'box'],
  microwave: ['微波炉', 'box'], oven: ['烤箱', 'box'], refrigerator: ['冰箱', 'box'], sink: ['水槽', 'box'],
  'hair drier': ['吹风机', 'bottle'], 'tie': ['领带', 'stick'],
};
export const SKIP = new Set(['person', 'cat', 'dog', 'bird', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe']);
export const labelZh = (l) => LABELS[l]?.[0] ?? l;

const AREA = { minX: -28, maxX: 28, nearZ: 12, farZ: -17 };

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** 把照片里的颜色变得更鲜艳一点，像卡通 */
function cartoonColor(hex) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, clamp(hsl.s * 1.4 + 0.1, 0, 0.85), clamp(hsl.l, 0.3, 0.75));
  return c;
}

// ---------- 各种卡通物件 ----------
// 每个函数返回 { top: 顶面高度, climbable: 能不能站上去 }，并负责加碰撞体
function propBox(scene, x, z, sx, h, sz, color, t = 0.06) {
  const m = part(new THREE.BoxGeometry(sx, h, sz), color, { t });
  m.position.set(x, h / 2, z);
  scene.add(m);
  addBox(x, h / 2, z, sx, h, sz);
  return m;
}

const BUILD = {
  book(scene, p) {
    // 叠成楼梯的书堆
    const n = p.tall ? 3 : 2;
    const colors = [p.color, new THREE.Color(0xe2574c), new THREE.Color(0x4c8fe2), new THREE.Color(0x59c26a)];
    let w = p.w, d = p.d;
    for (let i = 0; i < n; i++) {
      const b = propBox(scene, p.x + i * 0.4, p.z - i * 0.5, w, 1.2, d, colors[i % colors.length]);
      b.position.y = 0.6 + i * 1.2;
      const pages = new THREE.Mesh(new THREE.BoxGeometry(w - 0.3, 0.95, 0.05), toon(0xfdf6e3));
      pages.position.z = d / 2 + 0.01;
      b.add(pages);
      // propBox 加的碰撞体高度要改到这一层
      p.fixLast(0.6 + i * 1.2, 1.2);
      w *= 0.75; d *= 0.75;
    }
    return { top: n * 1.2, climbable: true, topX: p.x + (n - 1) * 0.4, topZ: p.z - (n - 1) * 0.5, topW: w / 0.75, topD: d / 0.75 };
  },
  phone(scene, p) {
    const m = propBox(scene, p.x, p.z, p.w * 0.55, 0.45, p.d * 1.3, 0x2b2b35);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(p.w * 0.5, p.d * 1.2), new THREE.MeshBasicMaterial({ color: p.color.clone().lerp(new THREE.Color(0x6fd3ff), 0.6) }));
    screen.rotation.x = -Math.PI / 2;
    screen.position.y = 0.23;
    m.add(screen);
    return { top: 0.45, climbable: true };
  },
  keyboard(scene, p) {
    const m = propBox(scene, p.x, p.z, p.w, 0.6, p.d * 0.5, p.color);
    for (let i = 0; i < 12; i++) {
      const k = part(new THREE.BoxGeometry(p.w / 14, 0.2, p.d * 0.12), 0xf4f4f4, { t: 0.02 });
      k.position.set(-p.w / 2 + (i + 1) * (p.w / 13), 0.38, ((i % 3) - 1) * p.d * 0.14);
      m.add(k);
    }
    return { top: 0.6, climbable: true };
  },
  laptop(scene, p) {
    const base = propBox(scene, p.x, p.z, p.w, 0.6, p.d * 0.7, 0xb8c0cc);
    const sh = p.w * 0.6;
    const scr = part(new THREE.BoxGeometry(p.w, sh, 0.3), 0x8a93a0);
    scr.position.set(p.x, 0.6 + sh / 2, p.z - p.d * 0.35);
    scene.add(scr);
    addBox(p.x, 0.6 + sh / 2, p.z - p.d * 0.35, p.w, sh, 0.3);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(p.w * 0.9, sh * 0.85), new THREE.MeshBasicMaterial({ color: 0x9fe0ff }));
    glow.position.z = 0.16;
    scr.add(glow);
    void base;
    return { top: 0.6, climbable: true };
  },
  mouse(scene, p) {
    const r = Math.min(p.w, p.d) * 0.45;
    const m = part(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), p.color);
    m.scale.set(r * 0.8, 1, r * 1.2);
    m.position.set(p.x, 0, p.z);
    scene.add(m);
    addBox(p.x, 0.5, p.z, r * 1.4, 1, r * 2);
    return { top: 1, climbable: true };
  },
  mug(scene, p) {
    const r = clamp(p.w / 2, 1.3, 3.2), h = clamp(r * 2.1, 3, 6.5);
    const m = part(new THREE.CylinderGeometry(r, r * 0.92, h, 28), p.color);
    m.position.set(p.x, h / 2, p.z);
    scene.add(m);
    const coffee = new THREE.Mesh(new THREE.CircleGeometry(r * 0.9, 24), toon(0x5a3420));
    coffee.rotation.x = -Math.PI / 2;
    coffee.position.set(p.x, h - 0.25, p.z);
    scene.add(coffee);
    const handle = part(new THREE.TorusGeometry(r * 0.5, r * 0.13, 8, 20), p.color);
    handle.position.set(p.x + r * 1.05, h * 0.55, p.z);
    scene.add(handle);
    addCyl(p.x, p.z, r, 0, h - 0.25);
    return { top: h - 0.25, climbable: true, r };
  },
  bowl(scene, p) {
    const r = clamp(p.w / 2, 1.5, 4);
    const m = part(new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), p.color, { extra: { side: THREE.DoubleSide } });
    m.position.set(p.x, r * 0.75, p.z);
    m.scale.y = 0.75;
    scene.add(m);
    addCyl(p.x, p.z, r, 0, r * 0.75);
    return { top: r * 0.75, climbable: true, r };
  },
  bottle(scene, p) {
    const r = clamp(p.w / 2.4, 0.9, 2.4), h = clamp(r * 4, 4.5, 10);
    const body = part(new THREE.CylinderGeometry(r, r, h * 0.7, 20), p.color, { extra: { transparent: true, opacity: 0.85 } });
    body.position.set(p.x, h * 0.35, p.z);
    scene.add(body);
    const shoulder = part(new THREE.CylinderGeometry(r * 0.35, r, h * 0.15, 20), p.color);
    shoulder.position.set(p.x, h * 0.775, p.z);
    scene.add(shoulder);
    const neck = part(new THREE.CylinderGeometry(r * 0.35, r * 0.35, h * 0.15, 14), p.color);
    neck.position.set(p.x, h * 0.925, p.z);
    scene.add(neck);
    const cap = part(new THREE.CylinderGeometry(r * 0.4, r * 0.4, 0.4, 14), 0xe2574c);
    cap.position.set(p.x, h + 0.2, p.z);
    scene.add(cap);
    const label = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, h * 0.22, 20, 1, true), toon(0xfdf6e3));
    label.position.set(p.x, h * 0.35, p.z);
    scene.add(label);
    addCyl(p.x, p.z, r, 0, h * 0.7);
    addCyl(p.x, p.z, r * 0.4, h * 0.7, h + 0.4);
    return { top: h * 0.7, climbable: false, r };
  },
  plant(scene, p) {
    const r = clamp(p.w / 3, 1.2, 3), h = r * 1.4;
    const pot = part(new THREE.CylinderGeometry(r, r * 0.75, h, 20), 0xc8693a);
    pot.position.set(p.x, h / 2, p.z);
    scene.add(pot);
    const soil = new THREE.Mesh(new THREE.CircleGeometry(r * 0.92, 20), toon(0x4a2c1a));
    soil.rotation.x = -Math.PI / 2;
    soil.position.set(p.x, h - 0.05, p.z);
    scene.add(soil);
    const green = p.color.clone().lerp(new THREE.Color(0x4caf50), 0.6);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const leaf = part(new THREE.SphereGeometry(r * 0.55, 12, 8), green);
      leaf.scale.set(0.5, 1.6, 0.25);
      leaf.position.set(p.x + Math.cos(a) * r * 0.5, h + r * 1.1, p.z + Math.sin(a) * r * 0.5);
      leaf.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
      scene.add(leaf);
    }
    addCyl(p.x, p.z, r, 0, h);
    return { top: h, climbable: true, r };
  },
  furniture(scene, p) {
    const h = 2.4;
    const m = propBox(scene, p.x, p.z, p.w, h, p.d, p.color);
    const back = part(new THREE.BoxGeometry(p.w, 2.5, 0.8), p.color.clone().multiplyScalar(0.85));
    back.position.set(0, h / 2 + 1.25, -p.d / 2 + 0.4);
    m.add(back);
    addBox(p.x, h + 1.25, p.z - p.d / 2 + 0.4, p.w, 2.5, 0.8);
    return { top: h, climbable: true };
  },
  screen(scene, p) {
    const h = clamp(p.w * 0.6, 3, 8);
    const stand = propBox(scene, p.x, p.z, p.w * 0.4, 0.5, p.d * 0.5, 0x333340);
    const panel = part(new THREE.BoxGeometry(p.w, h, 0.4), 0x222230);
    panel.position.set(p.x, 1.5 + h / 2, p.z - 0.3);
    scene.add(panel);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(p.w * 0.92, h * 0.88), new THREE.MeshBasicMaterial({ color: p.color.clone().lerp(new THREE.Color(0x6fd3ff), 0.5) }));
    glow.position.z = 0.21;
    panel.add(glow);
    const neck = part(new THREE.BoxGeometry(0.4, 1.2, 0.3), 0x333340);
    neck.position.set(p.x, 1, p.z - 0.3);
    scene.add(neck);
    addBox(p.x, 1.5 + h / 2, p.z - 0.3, p.w, h, 0.4);
    void stand;
    return { top: 0.5, climbable: true };
  },
  clock(scene, p) {
    const r = clamp(p.w / 2, 1.5, 3.5);
    const m = part(new THREE.CylinderGeometry(r, r, 0.6, 28), p.color);
    m.rotation.x = Math.PI / 2;
    m.position.set(p.x, r, p.z);
    scene.add(m);
    const face = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, 28), toon(0xfffaf0));
    face.position.set(p.x, r, p.z + 0.31);
    scene.add(face);
    for (const [len, rot] of [[0.6, 0.5], [0.8, 2.2]]) {
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.12, r * len, 0.05), toon(0x222222));
      hand.geometry.translate(0, (r * len) / 2, 0);
      hand.position.set(p.x, r, p.z + 0.34);
      hand.rotation.z = rot;
      scene.add(hand);
    }
    addBox(p.x, r, p.z, r * 2, r * 2, 0.6);
    return { top: r * 2, climbable: false };
  },
  stick(scene, p) {
    const len = clamp(p.w * 1.2, 5, 16);
    const m = propBox(scene, p.x, p.z, len, 0.7, 0.9, p.color, 0.04);
    m.rotation.y = 0;
    return { top: 0.7, climbable: true };
  },
  ball(scene, p) {
    const r = clamp(p.w / 2, 1, 2.6);
    const m = part(new THREE.SphereGeometry(r, 24, 16), p.color);
    m.position.set(p.x, r, p.z);
    scene.add(m);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(r * 0.25, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
    shine.position.set(p.x - r * 0.4, r * 1.5, p.z + r * 0.5);
    scene.add(shine);
    addCyl(p.x, p.z, r * 0.85, 0, r * 1.8);
    return { top: r * 1.8, climbable: true, r, food: true };
  },
  box(scene, p) {
    const h = clamp(p.w * 0.6, 1.5, 4.5);
    propBox(scene, p.x, p.z, p.w, h, p.d, p.color);
    return { top: h, climbable: true };
  },
};

/** 方糖楼梯：让高的物件也爬得上去 */
function addStairs(scene, x, frontZ, top) {
  const n = Math.ceil(top / 1.25) - 1;
  for (let i = 1; i <= n; i++) {
    const h = (top * i) / (n + 1);
    const z = frontZ + (n - i) * 1.6 + 0.8;
    const cube = part(new THREE.BoxGeometry(1.7, h, 1.7), 0xfffaf0, { t: 0.04 });
    cube.position.set(x, h / 2, z);
    scene.add(cube);
    addBox(x, h / 2, z, 1.7, h, 1.7);
  }
  return n * 1.6;
}

// ---------- 生成整个关卡 ----------
export function buildPhotoLevel(scene, data) {
  const R = rng(data.seed);
  const { W, H } = data;
  buildRoom(scene, { deskTint: cartoonColor(data.floor).lerp(new THREE.Color(0xffffff), 0.5) });

  // 照片当成远处巨大的背景墙
  const img = new Image();
  img.src = data.photo;
  const tex = new THREE.Texture(img);
  tex.colorSpace = THREE.SRGBColorSpace;
  img.onload = () => (tex.needsUpdate = true);
  const bw = 150, bh = (bw * H) / W;
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
  backdrop.position.set(0, bh / 2 - 25, -95);
  scene.add(backdrop);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(bw + 4, bh + 4, 1), toon(0xffffff));
  frame.position.set(0, bh / 2 - 25, -95.6);
  scene.add(frame);

  // 摆放物件（分数高的先放，避免重叠）
  const placed = [];
  const tops = [];
  const foods = [];
  const overlaps = (r) => placed.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.z0 < q.z1 && r.z1 > q.z0);
  const dets = [...data.objects].filter((o) => o.on !== false).sort((a, b) => b.score - a.score).slice(0, 10);

  for (const o of dets) {
    const kind = LABELS[o.label]?.[1] ?? 'box';
    const span = AREA.maxX - AREA.minX;
    let w = clamp((o.w / W) * span * 0.9, 2.5, 12);
    let d = clamp(w * 0.75, 2.5, 9);
    if (kind === 'stick') d = 1;
    const x0 = clamp(AREA.minX + ((o.x + o.w / 2) / W) * span, AREA.minX + w / 2, AREA.maxX - w / 2);
    const z0 = clamp(AREA.farZ + ((o.y + o.h) / H) * (AREA.nearZ - AREA.farZ), AREA.farZ + d / 2, AREA.nearZ - d / 2 - 6.5);
    const tall = o.h / o.w > 1.1;

    // 找一个不重叠的位置（左右、前后挪一挪）
    let pos = null;
    const stairRoom = 6.5;
    for (const [dx, dz] of [[0, 0], [4, 0], [-4, 0], [0, -4], [8, 0], [-8, 0], [4, -5], [-4, -5], [0, 5], [12, 0], [-12, 0]]) {
      const x = clamp(x0 + dx, AREA.minX + w / 2, AREA.maxX - w / 2), z = clamp(z0 + dz, AREA.farZ + d / 2, AREA.nearZ - d / 2 - 6.5);
      const fx = kind === 'stick' ? clamp(w * 1.2, 5, 16) : w;
      const r = { x0: x - fx / 2 - 1.2, x1: x + fx / 2 + 1.2, z0: z - d / 2 - 1.2, z1: z + d / 2 + stairRoom };
      if (!overlaps(r)) { pos = { x, z, r }; break; }
    }
    if (!pos) continue;
    placed.push(pos.r);

    const color = cartoonColor(o.color ?? '#cccccc');
    let lastBox = null;
    const p = {
      x: pos.x, z: pos.z, w, d, tall, color,
      // 书堆用：把最后加入的碰撞体移到正确的层
      fixLast: (cy, h) => {
        lastBox = colliders[colliders.length - 1];
        lastBox.minY = cy - h / 2;
        lastBox.maxY = cy + h / 2;
      },
    };
    const info = BUILD[kind](scene, p);
    const frontZ = pos.z + (info.r ?? d / 2);
    if (info.climbable && info.top > 2.2) {
      addStairs(scene, pos.x + (R() < 0.5 ? -0.6 : 0.6) * Math.min(w / 2, 1.5), frontZ, info.top);
    }
    if (info.climbable) {
      tops.push({ x: info.topX ?? pos.x, z: info.topZ ?? pos.z, y: info.top, w: info.topW ?? (info.r ? info.r * 1.4 : w), d: info.topD ?? (info.r ? info.r * 1.4 : d) });
    }
    if (info.food) foods.push(pos);
  }

  // ---------- 敌人与道具 ----------
  const spawn = new THREE.Vector3(0, 0, 18);
  const freeSpot = (minZ, maxZ, avoid = []) => {
    for (let i = 0; i < 80; i++) {
      const x = AREA.minX + R() * (AREA.maxX - AREA.minX);
      const z = minZ + R() * (maxZ - minZ);
      if (groundHeightAt(x, z, 0.6, 0.3) !== 0 || blockedAt(x, z, 1.4, 0, 1.6)) continue;
      if (avoid.some((a) => Math.hypot(a[0] - x, a[2] - z) < 4)) continue;
      return [x, 0, z];
    }
    return [AREA.minX + R() * 50, 0, minZ];
  };

  // Boss 放在后方最空旷的地方
  let bossPos = null, bestScore = -1;
  for (let i = 0; i < 60; i++) {
    const x = -20 + R() * 40, z = AREA.farZ + 1 + R() * 10;
    let clear = 99;
    for (let a = 0; a < 12; a++) {
      for (let rr = 1; rr < 6; rr += 1) {
        const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
        if (blockedAt(px, pz, 0.5, 0, 1.6) || groundHeightAt(px, pz, 0.1, 0.3) !== 0) { clear = Math.min(clear, rr); break; }
      }
    }
    if (clear > bestScore) { bestScore = clear; bossPos = [x, 0, z]; }
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(6.5, 7.1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(bossPos[0], 0.02, bossPos[2]);
  scene.add(ring);

  const insects = [{ type: 'beetle', pos: bossPos, leash: 8 }];
  const used = [bossPos, [spawn.x, 0, spawn.z]];
  const addBug = (type, pos, leash) => { insects.push({ type, pos, leash }); used.push(pos); };
  for (let i = 0; i < 4; i++) addBug('ant', freeSpot(-4, 11, used), 5);
  for (let i = 0; i < 2; i++) addBug('ladybug', freeSpot(-8, 6, used), 5);
  // 站在物件顶上的蚂蚁
  for (const t of tops) {
    if (t.y > 0.5 && t.w > 2.4 && t.d > 2.4 && R() < 0.6) addBug('ant', [t.x, t.y, t.z], Math.max(0.6, Math.min(t.w, t.d) / 2 - 0.8));
  }

  const pickups = [{ kind: 'toothpick', pos: [spawn.x + 2, 0, spawn.z - 2] }];
  const sorted = [...tops].sort((a, b) => b.y - a.y);
  const putOnTop = (kind, t, fallback) => pickups.push({ kind, pos: t ? [t.x + (t.w > 3 ? 0.8 : 0), t.y, t.z] : freeSpot(fallback[0], fallback[1], used) });
  putOnTop('eraser', sorted[0], [-10, 0]);
  putOnTop('shield', sorted[1], [-5, 8]);
  putOnTop('slingshot', sorted[2], [-12, 4]);
  for (const f of foods) pickups.push({ kind: 'crumb', pos: [f.x + 2.5, 0, f.z + 2.5] });
  while (pickups.filter((p) => p.kind === 'crumb').length < 3) pickups.push({ kind: 'crumb', pos: freeSpot(-10, 10, used) });

  const bp = new THREE.Vector3(...bossPos);
  const checkpoint = bp.clone().add(new THREE.Vector3(0, 0, 9));
  checkpoint.x = clamp(checkpoint.x, AREA.minX, AREA.maxX);
  checkpoint.y = groundHeightAt(checkpoint.x, checkpoint.z, 0.3, 50);
  if (checkpoint.y === -Infinity || blockedAt(checkpoint.x, checkpoint.z, 0.5, checkpoint.y, 1.6)) checkpoint.copy(spawn);

  return {
    id: 'photo',
    name: '🌍 我的世界 · 照片关卡',
    spawn,
    facing: Math.PI,
    camYaw: 0,
    bossTrigger: (p) => Math.hypot(p.x - bp.x, p.z - bp.z) < 12,
    checkpoint,
    insects,
    pickups,
    propCount: placed.length,
  };
}
