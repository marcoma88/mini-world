import * as THREE from 'three';
import { part, toon, addSkinnedOutline } from './toon.js';
import { groundHeightAt, blockedAt } from './physics.js';
import { gltfLoader } from './gltf.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export const INSECT_TYPES = {
  ant:     { name: '蚂蚁',     hp: 3,  speed: 3.2, dmg: 1, r: 0.5, aggro: 7,  atkRange: 1.2, atkCd: 1.1, xp: 10 },
  ladybug: { name: '瓢虫',     hp: 8,  speed: 2.0, dmg: 2, r: 0.75, aggro: 6, atkRange: 1.5, atkCd: 1.5, xp: 25 },
  beetle:  { name: '独角仙大王', hp: 40, speed: 2.4, dmg: 3, r: 1.5, aggro: 13, atkRange: 2.6, atkCd: 1.6, xp: 120, boss: true },
};

// Blender 做的虫子模型（scripts/blender/insects.py 生成）；载入失败就用原本的简易虫子
const ASSETS = {};
await Promise.all(Object.keys(INSECT_TYPES).map(async (t) => {
  try {
    ASSETS[t] = await gltfLoader.loadAsync(`models/${t}.glb`);
  } catch (e) {
    console.warn(`${t}.glb 载入失败，改用简易模型`, e);
  }
}));
const OUTLINE_T = { ant: 0.014, ladybug: 0.018, beetle: 0.035 };
const DIE_TIME = 0.9;

/** 复制一只有骨架的虫子：1 个材质（顶点颜色）+ 描边，所以每只只要 2 次绘制 */
function buildRigged(type) {
  const asset = ASSETS[type];
  const mesh = new THREE.Group();
  const model = SkeletonUtils.clone(asset.scene);
  mesh.add(model);
  const mat = toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide });
  const skinned = [];
  model.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  for (const o of skinned) {
    o.material = mat;
    o.castShadow = true;
    o.frustumCulled = false;
    addSkinnedOutline(o, OUTLINE_T[type]);
  }
  const mixer = new THREE.AnimationMixer(model);
  const acts = {};
  for (const clip of asset.animations) {
    const name = clip.name.split('|').pop();
    const a = mixer.clipAction(clip);
    a.play();
    a.setEffectiveWeight(name === 'idle' ? 1 : 0);
    acts[name] = { a, w: name === 'idle' ? 1 : 0, dur: clip.duration };
  }
  for (const n of ['attack', 'die']) if (acts[n]) acts[n].a.timeScale = 0; // 由程序直接控制播放到哪里
  return { mesh, mixer, acts, mats: [mat] };
}

function legs(group, color, count, spread, len, y, thick = 0.035) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const row = Math.floor(i / 2) - (count / 2 - 1) / 2;
    const pivot = new THREE.Group();
    pivot.position.set(side * spread, y, row * spread * 1.1);
    const leg = part(new THREE.CylinderGeometry(thick, thick * 0.7, len, 5), color, { t: 0.012 });
    leg.position.x = side * len * 0.45;
    leg.position.y = -len * 0.25;
    leg.rotation.z = side * 1.1;
    pivot.add(leg);
    group.add(pivot);
    list.push(pivot);
  }
  return list;
}

function eye(group, x, y, z, s, pupil = 0x111111) {
  const w = part(new THREE.SphereGeometry(s, 10, 8), 0xffffff, { t: 0.01 });
  w.position.set(x, y, z);
  const p = part(new THREE.SphereGeometry(s * 0.55, 8, 6), pupil, { noOutline: true });
  p.position.set(0, 0, s * 0.6);
  w.add(p);
  group.add(w);
}

function buildAnt() {
  const g = new THREE.Group();
  const c = 0x5a2f1c;
  const abd = part(new THREE.SphereGeometry(0.32, 14, 10), c);
  abd.scale.set(1, 0.9, 1.3);
  abd.position.set(0, 0.42, -0.45);
  const tho = part(new THREE.SphereGeometry(0.18, 12, 8), c);
  tho.position.set(0, 0.38, 0);
  const head = part(new THREE.SphereGeometry(0.25, 14, 10), c);
  head.position.set(0, 0.45, 0.36);
  g.add(abd, tho, head);
  eye(g, -0.12, 0.52, 0.53, 0.08);
  eye(g, 0.12, 0.52, 0.53, 0.08);
  for (const s of [-1, 1]) {
    const ant = part(new THREE.CylinderGeometry(0.018, 0.018, 0.4, 4), c, { t: 0.01 });
    ant.position.set(s * 0.1, 0.75, 0.48);
    ant.rotation.set(0.5, 0, s * -0.5);
    g.add(ant);
  }
  return { mesh: g, legs: legs(g, c, 6, 0.12, 0.5, 0.36) };
}

function buildLadybug() {
  const g = new THREE.Group();
  const shell = part(new THREE.SphereGeometry(0.62, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0xe8302a);
  shell.scale.set(1, 0.85, 1.15);
  shell.position.y = 0.22;
  g.add(shell);
  const line = part(new THREE.BoxGeometry(0.04, 0.55, 1.4), 0x111111, { noOutline: true });
  line.position.set(0, 0.48, 0);
  g.add(line);
  for (const [x, z] of [[0.3, 0.25], [-0.3, 0.25], [0.32, -0.3], [-0.32, -0.3], [0.15, -0.6], [-0.15, -0.6]]) {
    const dot = part(new THREE.SphereGeometry(0.11, 8, 6), 0x111111, { noOutline: true });
    dot.scale.y = 0.4;
    const y = 0.22 + Math.sqrt(Math.max(0, 1 - (x * x) / 0.38 - (z * z) / 0.5)) * 0.53;
    dot.position.set(x, y, z);
    g.add(dot);
  }
  const head = part(new THREE.SphereGeometry(0.28, 14, 10), 0x1a1a1a);
  head.position.set(0, 0.3, 0.68);
  g.add(head);
  eye(g, -0.12, 0.38, 0.88, 0.09);
  eye(g, 0.12, 0.38, 0.88, 0.09);
  return { mesh: g, legs: legs(g, 0x1a1a1a, 6, 0.3, 0.45, 0.22) };
}

function buildBeetle() {
  const g = new THREE.Group();
  const c = 0x2f4a3a;
  const shell = part(new THREE.SphereGeometry(1, 24, 16), c, { t: 0.05, extra: { emissive: 0x0a1a10 } });
  shell.scale.set(1.25, 0.8, 1.6);
  shell.position.y = 1;
  g.add(shell);
  const seam = part(new THREE.BoxGeometry(0.05, 0.4, 2.6), 0x1a2a20, { noOutline: true });
  seam.position.set(0, 1.72, -0.2);
  g.add(seam);
  const head = part(new THREE.SphereGeometry(0.6, 16, 12), 0x1e3326, { t: 0.05 });
  head.position.set(0, 0.95, 1.6);
  g.add(head);
  const horn = part(new THREE.ConeGeometry(0.22, 1.4, 10), 0x1e3326, { t: 0.04 });
  horn.position.set(0, 1.6, 2.05);
  horn.rotation.x = 0.7;
  g.add(horn);
  const hornTip = part(new THREE.ConeGeometry(0.14, 0.5, 8), 0x1e3326, { t: 0.03 });
  hornTip.position.set(0, 2.25, 2.25);
  hornTip.rotation.x = -0.4;
  g.add(hornTip);
  eye(g, -0.3, 1.1, 2.05, 0.15, 0xff3020);
  eye(g, 0.3, 1.1, 2.05, 0.15, 0xff3020);
  return { mesh: g, legs: legs(g, 0x1a2a20, 6, 0.7, 1.2, 0.8, 0.08) };
}

const BUILDERS = { ant: buildAnt, ladybug: buildLadybug, beetle: buildBeetle };

export class Insect {
  constructor(scene, type, pos, leash) {
    this.type = type;
    this.def = INSECT_TYPES[type];
    this.hp = this.def.hp;
    this.r = this.def.r;
    this.pos = new THREE.Vector3(...pos);
    this.pos.y = groundHeightAt(this.pos.x, this.pos.z, 0.05, this.pos.y + 0.3);
    this.home = this.pos.clone();
    this.leash = leash;
    this.knock = new THREE.Vector3();
    this.cd = Math.random();
    this.walkT = Math.random() * 10;
    this.wanderT = 0;
    this.target = null;
    this.facing = Math.random() * Math.PI * 2;
    this.flash = 0;
    this.lunge = 0;
    this.dead = false;
    this.state = 'idle';
    this.stateT = 0;

    if (ASSETS[type]) {
      const r = buildRigged(type);
      this.mesh = r.mesh;
      this.mixer = r.mixer;
      this.acts = r.acts;
      this.mats = r.mats;
      this.legs = [];
      this.atkT = -1;
    } else {
      const { mesh, legs } = BUILDERS[type]();
      this.mesh = mesh;
      this.legs = legs;
      this.mats = [];
      mesh.traverse((o) => { if (o.isMesh && o.material.isMeshToonMaterial) this.mats.push(o.material); });
    }
    const mesh = this.mesh;
    mesh.position.copy(this.pos);
    scene.add(mesh);
    this.scene = scene;
  }

  tryMove(dx, dz) {
    const nx = this.pos.x + dx, nz = this.pos.z + dz;
    const g = groundHeightAt(nx, nz, 0.05, this.pos.y + 0.3);
    if (g === -Infinity || g < this.pos.y - 0.4) return false; // 前面是悬崖
    if (blockedAt(nx, nz, this.r * 0.7, this.pos.y, 0.8)) return false; // 前面有墙
    this.pos.set(nx, g, nz);
    return true;
  }

  hit(dmg, from, knock = 5) {
    if (this.dead) return false;
    this.hp -= dmg;
    this.flash = 0.15;
    this.squash = 1;
    const dx = this.pos.x - from.x, dz = this.pos.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    const k = this.def.boss ? knock * 0.25 : knock;
    this.knock.set((dx / d) * k, 0, (dz / d) * k);
    if (this.state === 'idle') this.state = 'chase';
    if (this.hp <= 0) {
      this.dead = true;
      // 有骨架的虫子：翻肚子倒下再消失；简易虫子直接消失
      if (this.mixer) this.dieT = 0;
      else this.scene.remove(this.mesh);
      return true;
    }
    return false;
  }

  /** 倒下的动画（翻过来、缩小、消失） */
  updateDying(dt) {
    if (this.dieT == null) return;
    this.dieT += dt;
    const die = this.acts.die;
    for (const n in this.acts) this.acts[n].a.setEffectiveWeight(n === 'die' ? 1 : 0);
    die.a.time = Math.min(this.dieT / (DIE_TIME * 0.7), 1) * die.dur * 0.999;
    const k = Math.max(0, (this.dieT - DIE_TIME * 0.7) / (DIE_TIME * 0.3));
    this.mesh.scale.setScalar(Math.max(0.01, 1 - k));
    this.flash = Math.max(0, this.flash - dt);
    this.mats[0].emissive.setHex(this.flash > 0 ? 0xffffff : 0x000000);
    this.mixer.update(dt);
    if (this.dieT >= DIE_TIME) {
      this.scene.remove(this.mesh);
      this.dieT = null;
    }
  }

  /** 有骨架的虫子：按状态平滑切换动作 */
  animateRig(dt, moving, speed) {
    const acts = this.acts;
    const base = this.state === 'windup' && acts.windup ? 'windup'
      : this.state === 'charge' && acts.charge ? 'charge'
      : moving ? 'walk' : 'idle';
    if (this.atkT >= 0) this.atkT += dt / acts.attack.dur;
    if (this.atkT >= 1) this.atkT = -1;
    const atkW = this.atkT >= 0 ? Math.sin(Math.min(this.atkT, 1) * Math.PI) ** 0.35 : 0;
    acts.attack.a.time = Math.max(0, this.atkT) * acts.attack.dur;
    const k = 1 - Math.exp(-dt * 10);
    for (const n in acts) {
      if (n === 'attack' || n === 'die') continue;
      const s = acts[n];
      s.w += ((n === base ? 1 : 0) - s.w) * k;
      s.a.setEffectiveWeight(s.w * (1 - atkW));
    }
    acts.attack.a.setEffectiveWeight(atkW);
    acts.die.a.setEffectiveWeight(0);
    // 走路动画的快慢跟着实际速度（走得慢就小碎步）
    acts.walk.a.timeScale = THREE.MathUtils.clamp(speed * 0.34, 0.3, 2);
    this.mixer.update(dt);
  }

  update(dt, player) {
    if (this.dead) {
      if (this.mixer) this.updateDying(dt);
      return;
    }
    const p = player.body.pos;
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const dy = Math.abs(p.y - this.pos.y);
    const playerNearHome = Math.hypot(p.x - this.home.x, p.z - this.home.z) < this.leash + 4;
    const canSee = !player.dead && dy < 1.6 && playerNearHome;
    const d = this.def;

    this.cd -= dt;
    this.stateT += dt;
    let mx = 0, mz = 0, speed = d.speed;

    // 击退
    if (this.knock.lengthSq() > 0.01) {
      this.tryMove(this.knock.x * dt, this.knock.z * dt);
      this.knock.multiplyScalar(Math.max(0, 1 - 8 * dt));
    }

    if (d.boss && this.state === 'windup') {
      // Boss 冲撞前的预备动作（给玩家闪避的提示）
      this.mesh.position.x = this.pos.x + (Math.random() - 0.5) * 0.15;
      if (this.stateT > 0.7) { this.state = 'charge'; this.stateT = 0; }
      this.facing = Math.atan2(this.chargeDir.x, this.chargeDir.z);
    } else if (d.boss && this.state === 'charge') {
      mx = this.chargeDir.x; mz = this.chargeDir.z; speed = 13;
      if (this.stateT > 0.7) { this.state = 'chase'; this.stateT = 0; this.cd = 1.5; }
      if (dist < this.r + 0.6 && dy < 1.6) player.takeDamage(d.dmg + 1, this.pos);
    } else if (canSee && dist < d.aggro) {
      this.state = 'chase';
      if (dist > d.atkRange * 0.8) { mx = dx / dist; mz = dz / dist; }
      this.facing = Math.atan2(dx, dz);
      if (dist < d.atkRange && this.cd <= 0) {
        this.cd = d.atkCd;
        this.lunge = 0.3;
        this.atkT = 0;
        this.attacked = player.takeDamage(d.dmg, this.pos);
      }
      if (d.boss && this.cd <= 0 && dist > 4 && dist < 11 && this.stateT > 2.5) {
        this.state = 'windup';
        this.stateT = 0;
        this.chargeDir = new THREE.Vector3(dx / dist, 0, dz / dist);
      }
    } else {
      // 闲逛 / 回家
      this.state = 'idle';
      const hx = this.home.x - this.pos.x, hz = this.home.z - this.pos.z;
      if (Math.hypot(hx, hz) > this.leash) {
        this.target = this.home.clone();
      }
      this.wanderT -= dt;
      if (!this.target || this.wanderT <= 0) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * this.leash * 0.7;
        this.target = new THREE.Vector3(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
        this.wanderT = 2 + Math.random() * 3;
      }
      const tx = this.target.x - this.pos.x, tz = this.target.z - this.pos.z;
      const td = Math.hypot(tx, tz);
      if (td > 0.3) { mx = tx / td; mz = tz / td; speed *= 0.45; }
    }

    const moving = mx !== 0 || mz !== 0;
    if (moving) {
      if (!this.tryMove(mx * speed * dt, mz * speed * dt)) {
        // 撞墙就分别尝试 x / z 方向滑动
        if (!this.tryMove(mx * speed * dt, 0)) this.tryMove(0, mz * speed * dt);
        if (this.state === 'idle') this.wanderT = 0;
        if (this.state === 'charge') this.stateT = 1;
      }
      if (this.state !== 'windup') {
        let diff = Math.atan2(mx, mz) - this.facing;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.facing += diff * Math.min(1, 10 * dt);
      }
      this.walkT += dt * speed * 4;
    }

    // 动画
    if (this.state !== 'windup') this.mesh.position.copy(this.pos);
    else this.mesh.position.y = this.pos.y;
    this.mesh.rotation.y = this.facing;
    if (this.mixer) this.animateRig(dt, moving, speed);
    else this.legs.forEach((l, i) => (l.rotation.x = Math.sin(this.walkT + (i % 2 ? Math.PI : 0) + i) * 0.5));
    this.lunge = Math.max(0, this.lunge - dt);
    const lungeOff = Math.sin((this.lunge / 0.3) * Math.PI) * (d.boss ? 0.8 : 0.35);
    this.mesh.position.x += Math.sin(this.facing) * lungeOff;
    this.mesh.position.z += Math.cos(this.facing) * lungeOff;
    if (this.state === 'windup' && !this.mixer) this.mesh.rotation.x = -0.25;
    else this.mesh.rotation.x = 0;

    // 被打中时压扁再弹回来
    this.squash = Math.max(0, (this.squash ?? 0) - dt * 5);
    const q = Math.sin(this.squash * Math.PI) * this.squash;
    this.mesh.scale.set(1 + 0.35 * q, 1 - 0.4 * q, 1 + 0.35 * q);
    this.flash = Math.max(0, this.flash - dt);
    const e = this.flash > 0 ? 0xffffff : this.def.boss ? 0x0a1a10 : 0x000000;
    for (const m of this.mats) m.emissive.setHex(e);
  }
}

/** 虫子之间互相推开，避免叠在一起 */
export function separate(insects) {
  for (let i = 0; i < insects.length; i++) {
    const a = insects[i];
    if (a.dead) continue;
    for (let j = i + 1; j < insects.length; j++) {
      const b = insects[j];
      if (b.dead || Math.abs(a.pos.y - b.pos.y) > 1) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const d = Math.hypot(dx, dz), min = (a.r + b.r) * 0.8;
      if (d > 0.001 && d < min) {
        const push = (min - d) / 2;
        a.tryMove((-dx / d) * push, (-dz / d) * push);
        b.tryMove((dx / d) * push, (dz / d) * push);
      }
    }
  }
}
