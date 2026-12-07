import * as THREE from 'three';
import { part, toon, canvasTexture, addSkinnedOutline } from './toon.js';
import { addBox, addCyl, clearColliders } from './physics.js';
import { gltfLoader } from './gltf.js';

// Blender 做的书桌道具 + 烘焙好的桌面接触阴影（scripts/blender/desk.py 生成）
// 载入失败就用原本的简易道具
let DESK_PROPS = null, DESK_AO = null;
try {
  [DESK_PROPS, DESK_AO] = await Promise.all([
    gltfLoader.loadAsync('models/desk_props.glb'),
    new THREE.TextureLoader().loadAsync('models/desk_ao.png'),
  ]);
} catch (e) {
  console.warn('书桌道具模型载入失败，改用简易道具', e);
}

/** Blender 道具：一个卡通材质 + 一个发光材质，全部只要 3 次绘制 */
function addDeskProps(scene) {
  const model = DESK_PROPS.scene;
  const meshes = [];
  model.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const m of meshes) {
    if (m.material.name === 'Glow') {
      m.material = new THREE.MeshBasicMaterial({ vertexColors: true });
    } else {
      m.material = toon(0xffffff, { vertexColors: true });
      m.castShadow = true;
      addSkinnedOutline(m, 0.05);
    }
    m.receiveShadow = true;
  }
  scene.add(model);
  // 桌面上的接触阴影：一张贴在桌面上的「正片叠底」图
  DESK_AO.colorSpace = THREE.SRGBColorSpace;
  const ao = new THREE.Mesh(
    new THREE.PlaneGeometry(70, 44),
    new THREE.MeshBasicMaterial({ map: DESK_AO, blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false }),
  );
  ao.rotation.x = -Math.PI / 2;
  ao.position.y = 0.01;
  ao.renderOrder = -1;
  scene.add(ao);
}

// 第一关：书桌大冒险。桌面 y=0，范围 x -35..35, z -22..22
export const DESK = { minX: -35, maxX: 35, minZ: -22, maxZ: 22 };
export const SPAWN = new THREE.Vector3(-29, 0, 15);

export function solidBox(scene, cx, cy, cz, sx, sy, sz, color, opts = {}) {
  const m = part(new THREE.BoxGeometry(sx, sy, sz), color, { t: opts.t ?? 0.06, extra: opts.extra });
  m.position.set(cx, cy, cz);
  scene.add(m);
  if (opts.collide !== false) addBox(cx, cy, cz, sx, sy, sz);
  return m;
}

const woodTex = () =>
  canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#d9a066';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = `rgba(140,80,35,${0.12 + Math.random() * 0.18})`;
      g.lineWidth = 2 + Math.random() * 5;
      const y = Math.random() * h;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x / 60 + i) * 6);
      g.stroke();
    }
  }, [3, 2]);

const rulerTex = () =>
  canvasTexture(1024, 64, (g, w, h) => {
    g.fillStyle = '#ffd84a';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#5a4210';
    for (let i = 0; i <= 100; i++) {
      const x = (i / 100) * w;
      g.fillRect(x, 0, 2, i % 10 === 0 ? 30 : i % 5 === 0 ? 20 : 12);
    }
    g.font = 'bold 18px sans-serif';
    for (let i = 0; i <= 10; i++) g.fillText(String(i), (i / 10) * w + 4, 52);
  });

function book(scene, cx, cy, cz, sx, sy, sz, cover) {
  const m = solidBox(scene, cx, cy, cz, sx, sy, sz, cover);
  // 书页（白色的一边）
  const pages = new THREE.Mesh(new THREE.BoxGeometry(sx - 0.3, sy * 0.8, 0.05), toon(0xfdf6e3));
  pages.position.set(0, 0, sz / 2 + 0.01);
  m.add(pages);
  return m;
}

/** 共用的房间：灯光、地板、墙、窗、书桌。opts.deskTint 可以给桌面染色 */
export function buildRoom(scene, opts = {}) {
  clearColliders();

  // ---------- 灯光与房间 ----------
  scene.background = new THREE.Color(0xf6e3c4);
  scene.fog = new THREE.Fog(0xf6e3c4, 70, 220);

  scene.add(new THREE.HemisphereLight(0xfff6e5, 0x9a7454, 1.4));
  const sun = new THREE.DirectionalLight(0xfff0d6, 2.2);
  sun.position.set(-30, 50, 25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -45; sc.right = 45; sc.top = 35; sc.bottom = -35; sc.near = 1; sc.far = 140;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // 地板与墙（只是背景，很远）
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), toon(0x9b6b4a));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -40;
  scene.add(floor);
  const wallMat = toon(0xf1cf9c, { side: THREE.BackSide });
  const room = new THREE.Mesh(new THREE.BoxGeometry(260, 200, 220), wallMat);
  room.position.set(0, 60, -20);
  scene.add(room);
  // 窗户
  const win = new THREE.Mesh(new THREE.PlaneGeometry(70, 50), new THREE.MeshBasicMaterial({ color: 0xbfe6ff }));
  win.position.set(0, 30, -129);
  scene.add(win);
  const frameMat = toon(0xffffff);
  for (const [x, y, w, h] of [[0, 30, 2, 52], [0, 55, 72, 2], [0, 5, 72, 2], [-35, 30, 2, 52], [35, 30, 2, 52], [0, 30, 72, 1.5]]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 1), frameMat);
    f.position.set(x, y, -128.5);
    scene.add(f);
  }

  // ---------- 书桌 ----------
  const desk = new THREE.Mesh(new THREE.BoxGeometry(70, 3, 44), toon(opts.deskTint ?? 0xffffff, { map: woodTex() }));
  desk.position.set(0, -1.5, 0);
  desk.receiveShadow = true;
  scene.add(desk);
  addBox(0, -1.5, 0, 70, 3, 44);
  for (const [x, z] of [[-32, -19], [32, -19], [-32, 19], [32, 19]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(3, 37, 3), toon(0xb9824c));
    leg.position.set(x, -21.5, z);
    scene.add(leg);
  }

  return { sun };
}

/** 第 1 关：书桌大冒险 */
export function buildDeskLevel(scene) {
  buildRoom(scene);
  if (DESK_PROPS) {
    addDeskProps(scene);
    addDeskColliders();
  } else {
    buildSimpleDeskProps(scene);
  }
  // 台灯的暖光（两种道具都用）
  const lampLight = new THREE.PointLight(0xffd27a, 120, 40, 1.6);
  lampLight.position.set(-23.4, 10.8, -14);
  scene.add(lampLight);

  // ---------- Boss 竞技场：粉笔圈 ----------
  const ring = new THREE.Mesh(new THREE.RingGeometry(9.5, 10.2, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(24, 0.02, 3);
  scene.add(ring);

  return LEVEL1;
}

/** 碰撞箱：跟原本简易道具完全一样（玩法不变） */
function addDeskColliders() {
  addBox(-10, 0.6, 0, 8, 1.2, 8);        // 书 1
  addBox(-9, 1.8, 0.5, 6, 1.2, 6);       // 书 2
  addBox(-7, 3.0, -0.3, 4.5, 1.2, 5);    // 书 3
  addBox(-1.125, 3.75, 0, 9.25, 0.3, 2.4); // 尺子桥
  addBox(6, 1.95, 0, 6, 3.9, 6);         // 纸巾盒
  addBox(6, 0.45, 7, 14.6, 0.9, 0.9);    // 铅笔
  addCyl(12, -10, 2.5, 0, 5.5);          // 咖啡杯
  addBox(17, 0.75, -3, 3, 1.5, 3);       // 便利贴
  addBox(-2, 0.2, -13, 5, 0.4, 9);       // 手机
  addCyl(-27, -16, 2.6, 0, 0.6);         // 台灯底座
  addCyl(-27, -16, 0.3, 0.6, 12.3);      // 台灯杆
}

/** 原本的简易道具（Blender 模型载入失败时用） */
function buildSimpleDeskProps(scene) {

  // ---------- 书本楼梯 ----------
  book(scene, -10, 0.6, 0, 8, 1.2, 8, 0xe2574c);
  book(scene, -9, 1.8, 0.5, 6, 1.2, 6, 0x4c8fe2);
  book(scene, -7, 3.0, -0.3, 4.5, 1.2, 5, 0x59c26a);

  // ---------- 尺子桥 ----------
  const ruler = solidBox(scene, -1.125, 3.75, 0, 9.25, 0.3, 2.4, 0xffffff, { extra: { map: rulerTex() }, t: 0.03 });
  ruler.castShadow = true;

  // ---------- 纸巾盒 ----------
  const tissueTex = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#7ac8e8';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff88';
    for (let i = 0; i < 14; i++) {
      g.beginPath();
      g.arc(Math.random() * w, Math.random() * h, 10 + Math.random() * 18, 0, Math.PI * 2);
      g.fill();
    }
  });
  solidBox(scene, 6, 1.95, 0, 6, 3.9, 6, 0xffffff, { extra: { map: tissueTex } });
  const tuft = part(new THREE.SphereGeometry(1, 16, 12), 0xffffff, { t: 0.05 });
  tuft.scale.set(1.2, 1.3, 0.5);
  tuft.position.set(4.2, 4.4, 2.2);
  tuft.rotation.z = 0.4;
  scene.add(tuft);

  // ---------- 铅笔（横躺，要跳过去） ----------
  const pencil = new THREE.Group();
  const shaft = part(new THREE.CylinderGeometry(0.45, 0.45, 12, 6), 0xffc531, { t: 0.04 });
  shaft.rotation.z = Math.PI / 2;
  pencil.add(shaft);
  const wood = part(new THREE.ConeGeometry(0.45, 1.2, 6), 0xf3d1a0, { t: 0.03 });
  wood.rotation.z = -Math.PI / 2;
  wood.position.x = 6.6;
  pencil.add(wood);
  const lead = part(new THREE.ConeGeometry(0.15, 0.4, 6), 0x333333, { noOutline: true });
  lead.rotation.z = -Math.PI / 2;
  lead.position.x = 7.3;
  pencil.add(lead);
  const eraserEnd = part(new THREE.CylinderGeometry(0.45, 0.45, 1, 12), 0xff8fb1, { t: 0.03 });
  eraserEnd.rotation.z = Math.PI / 2;
  eraserEnd.position.x = -6.6;
  pencil.add(eraserEnd);
  pencil.position.set(6, 0.45, 7);
  scene.add(pencil);
  addBox(6, 0.45, 7, 14.6, 0.9, 0.9);

  // ---------- 咖啡杯 ----------
  const mug = part(new THREE.CylinderGeometry(2.5, 2.3, 5.5, 32), 0xffffff, { t: 0.06 });
  mug.position.set(12, 2.75, -10);
  scene.add(mug);
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(2.3, 32), toon(0x5a3420));
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.set(12, 5.3, -10);
  scene.add(coffee);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(2.53, 2.48, 0.8, 32, 1, true), toon(0xe2574c));
  stripe.position.set(12, 3.5, -10);
  scene.add(stripe);
  const handle = part(new THREE.TorusGeometry(1.3, 0.35, 10, 24), 0xffffff, { t: 0.05 });
  handle.position.set(14.8, 2.9, -10);
  scene.add(handle);
  addCyl(12, -10, 2.5, 0, 5.5);

  // ---------- 便利贴 ----------
  solidBox(scene, 17, 0.75, -3, 3, 1.5, 3, 0xffe970);

  // ---------- 手机（横躺） ----------
  const phone = solidBox(scene, -2, 0.2, -13, 5, 0.4, 9, 0x2b2b35);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 8.2), new THREE.MeshBasicMaterial({ color: 0x6fd3ff }));
  screen.rotation.x = -Math.PI / 2;
  screen.position.y = 0.21;
  phone.add(screen);

  // ---------- 台灯（装饰 + 柱子） ----------
  const lampBase = part(new THREE.CylinderGeometry(2.2, 2.6, 0.6, 24), 0x5d6bd6);
  lampBase.position.set(-27, 0.3, -16);
  scene.add(lampBase);
  addCyl(-27, -16, 2.6, 0, 0.6);
  const arm1 = part(new THREE.CylinderGeometry(0.25, 0.25, 12, 8), 0x5d6bd6);
  arm1.position.set(-27, 6.3, -16);
  scene.add(arm1);
  addCyl(-27, -16, 0.3, 0.6, 12.3);
  const shade = part(new THREE.ConeGeometry(3, 3.5, 24, 1, true), 0x5d6bd6, { extra: { side: THREE.DoubleSide } });
  shade.position.set(-24, 12, -14);
  shade.rotation.z = -0.5;
  scene.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff3b0 }));
  bulb.position.set(-23.4, 10.8, -14);
  scene.add(bulb);

  // ---------- 散落的回形针（装饰） ----------
  for (const [x, z, r] of [[-20, -4, 0.3], [0, 17, 1.4], [26, 16, 2.2], [-15, -18, 0.9]]) {
    const clip = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.07, 6, 20), toon(0xc8d0d8));
    clip.scale.set(1, 2.2, 1);
    clip.rotation.set(-Math.PI / 2, 0, r);
    clip.position.set(x, 0.07, z);
    scene.add(clip);
  }
}

// 关卡里的道具和敌人位置
const LEVEL1 = {
  id: 'desk',
  name: '第 1 关 · 书桌大冒险',
  spawn: SPAWN,
  facing: Math.PI / 2,
  camYaw: -Math.PI / 2,
  bossTrigger: (p) => p.x > 16,
  checkpoint: new THREE.Vector3(14, 0, 3),
  pickups: [
    { kind: 'toothpick', pos: [-24, 0, 10] },
    { kind: 'shield', pos: [-7.5, 3.6, -0.3] },
    { kind: 'eraser', pos: [6.5, 3.9, -1] },
    { kind: 'slingshot', pos: [-2, 0.4, -14] },
    { kind: 'crumb', pos: [0, 0, -4] },
    { kind: 'crumb', pos: [14, 0, 12] },
    { kind: 'crumb', pos: [-20, 0, -8] },
  ],
  insects: [
    { type: 'ant', pos: [-18, 0, 12], leash: 6 },
    { type: 'ant', pos: [-17, 0, 6], leash: 6 },
    { type: 'ant', pos: [-14, 0, 14], leash: 6 },
    { type: 'ant', pos: [-10.5, 2.4, 1.5], leash: 1.2 },
    { type: 'ant', pos: [7.5, 3.9, 1.5], leash: 1.5 },
    { type: 'ant', pos: [14, 0, -4], leash: 5 },
    { type: 'ant', pos: [7, 0, -6], leash: 5 },
    { type: 'ladybug', pos: [4, 0, 15], leash: 6 },
    { type: 'ladybug', pos: [9, 0, 13], leash: 6 },
    { type: 'ladybug', pos: [4, 0, -17], leash: 5 },
    { type: 'beetle', pos: [25, 0, 3], leash: 10 },
  ],
};
