import * as THREE from 'three';
import { part, toon } from './toon.js';

// 武器基础数值；dmgUp = 每升一级增加的攻击力
export const WEAPONS = {
  fist:      { name: '小拳头',     icon: '👊', dmg: 1, dmgUp: 1, range: 1.4, cd: 0.35, arc: 0.2 },
  toothpick: { name: '牙签剑',     icon: '🗡️', dmg: 2, dmgUp: 1, range: 2.1, cd: 0.38, arc: 0.1 },
  eraser:    { name: '橡皮擦锤',   icon: '🔨', dmg: 5, dmgUp: 2, range: 2.4, cd: 0.75, arc: -0.4, knock: 9 },
  slingshot: { name: '回形针弹弓', icon: '🏹', dmg: 2, dmgUp: 1, cd: 0.45, ranged: true, speed: 22 },
};

export const PICKUP_INFO = {
  toothpick: '获得【牙签剑】！攻击力 2',
  eraser: '获得【橡皮擦锤】！攻击力 5，能击退敌人',
  slingshot: '获得【回形针弹弓】！可以远距离射击',
  shield: '获得【瓶盖盾牌】！受到伤害减半',
  crumb: '吃了饼干屑，恢复 2 点生命',
};

/** 武器模型：沿 +Y 方向延伸，握把在原点 */
export function buildWeaponMesh(id) {
  const g = new THREE.Group();
  if (id === 'toothpick') {
    const stick = part(new THREE.CylinderGeometry(0.035, 0.05, 1.1, 8), 0xf0d6a8, { t: 0.015 });
    stick.position.y = 0.45;
    const tip = part(new THREE.ConeGeometry(0.035, 0.22, 8), 0xf0d6a8, { t: 0.015 });
    tip.position.y = 1.1;
    const guard = part(new THREE.BoxGeometry(0.28, 0.06, 0.08), 0x8a5a2b, { t: 0.015 });
    guard.position.y = 0.02;
    g.add(stick, tip, guard);
  } else if (id === 'eraser') {
    const handle = part(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 6), 0xffc531, { t: 0.015 });
    handle.position.y = 0.3;
    const head = part(new THREE.BoxGeometry(0.5, 0.3, 0.3), 0xff8fb1, { t: 0.02 });
    head.position.y = 0.75;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.32, 0.32), toon(0x7ac8e8));
    band.position.y = 0.75;
    g.add(handle, head, band);
  } else if (id === 'slingshot') {
    const mat = 0xc8d0d8;
    const stem = part(new THREE.CylinderGeometry(0.035, 0.035, 0.35, 6), mat, { t: 0.012 });
    stem.position.y = 0.15;
    const l = part(new THREE.CylinderGeometry(0.03, 0.03, 0.32, 6), mat, { t: 0.012 });
    l.position.set(-0.1, 0.42, 0);
    l.rotation.z = 0.5;
    const r = l.clone();
    r.position.x = 0.1;
    r.rotation.z = -0.5;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 4), toon(0xe2574c));
    band.rotation.z = Math.PI / 2;
    band.position.y = 0.56;
    g.add(stem, l, r, band);
  }
  return g;
}

export function buildShieldMesh() {
  const cap = part(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 20), 0xe2574c, { t: 0.02 });
  const star = new THREE.Mesh(new THREE.CircleGeometry(0.14, 5), toon(0xffe970));
  star.rotation.x = -Math.PI / 2;
  star.position.y = 0.045;
  cap.add(star);
  return cap;
}

function buildCrumb() {
  const c = part(new THREE.DodecahedronGeometry(0.3, 0), 0xd9a066, { t: 0.02 });
  c.scale.set(1, 0.7, 1.2);
  return c;
}

export class Pickup {
  constructor(scene, kind, pos) {
    this.kind = kind;
    this.taken = false;
    this.root = new THREE.Group();
    this.root.position.set(...pos);
    let model;
    if (kind === 'shield') { model = buildShieldMesh(); model.rotation.x = Math.PI / 2; model.scale.setScalar(1.6); }
    else if (kind === 'crumb') model = buildCrumb();
    else { model = buildWeaponMesh(kind); model.scale.setScalar(1.4); model.position.y = -0.5; }
    this.spin = new THREE.Group();
    this.spin.add(model);
    this.spin.position.y = 1;
    this.root.add(this.spin);
    // 发光圈，让玩家容易看到
    const glow = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.8, 32),
      new THREE.MeshBasicMaterial({ color: kind === 'crumb' ? 0x9cff8a : 0xfff27a, transparent: true, opacity: 0.8, side: THREE.DoubleSide }),
    );
    glow.material.color.multiplyScalar(2.2); // 亮一点，配合泛光会发光
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.03;
    this.glow = glow;
    this.root.add(glow);
    scene.add(this.root);
    this.scene = scene;
    this.t = Math.random() * 6;
  }

  update(dt) {
    this.t += dt;
    this.spin.rotation.y += dt * 2;
    this.spin.position.y = 1 + Math.sin(this.t * 3) * 0.15;
    this.glow.scale.setScalar(1 + Math.sin(this.t * 4) * 0.15);
  }

  take() {
    this.taken = true;
    this.scene.remove(this.root);
  }
}
