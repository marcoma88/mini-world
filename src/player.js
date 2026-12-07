import * as THREE from 'three';
import { part, toon, canvasTexture, addSkinnedOutline } from './toon.js';
import { moveBody } from './physics.js';
import { WEAPONS, buildWeaponMesh, buildShieldMesh } from './items.js';
import { gltfLoader } from './gltf.js';

const SPEED = 6.5;
const JUMP = 9.2;
const DOUBLE_JUMP = 8;

// Blender 做的小人（scripts/blender/character.py 生成）；载入失败就用原本的简易小人
let ASSET = null;
try {
  ASSET = await gltfLoader.loadAsync('models/player.glb');
} catch (e) {
  console.warn('player.glb 载入失败，改用简易小人', e);
}

// 下半身的骨头：跑跳时永远跟着基本动作；上半身可以被挥打动作盖过去
const LOWER = new Set(['root', 'hips', 'leg_L', 'leg_R', 'foot_L', 'foot_R']);
const BASE_ANIMS = ['idle', 'run', 'jump', 'celebrate'];

function splitClip(clip, lower) {
  const tracks = clip.tracks.filter((t) => LOWER.has(t.name.split('.')[0]) === lower);
  return new THREE.AnimationClip(`${clip.name}_${lower ? 'lo' : 'up'}`, clip.duration, tracks);
}

/** 默认卡通脸（第 3 步会换成手机拍的真人脸） */
export function defaultFace() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#ffd9b8';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#2b1a10';
    g.beginPath(); g.ellipse(80, 120, 16, 24, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(176, 120, 16, 24, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(86, 110, 6, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(182, 110, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,120,120,0.5)';
    g.beginPath(); g.ellipse(52, 165, 22, 12, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(204, 165, 22, 12, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#2b1a10';
    g.lineWidth = 8;
    g.lineCap = 'round';
    g.beginPath(); g.arc(128, 160, 28, 0.2, Math.PI - 0.2); g.stroke();
  });
}

export class Player {
  constructor(scene) {
    this.body = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), r: 0.35, h: 1.6, grounded: false };
    this.maxHp = 10;
    this.hp = 10;
    this.invuln = 0;
    this.facing = Math.PI / 2;
    this.weapons = ['fist'];
    this.weapon = 'fist';
    this.hasShield = false;
    this.attackT = -1;
    this.attackCd = 0;
    this.pendingHit = false;
    this.walkT = 0;
    this.coyote = 0;
    this.airJumps = 1;
    this.dead = false;
    this.flip = 1;
    this.events = []; // 给音效/特效用：jump, djump, land, swing
    this.groundY = 0;
    if (ASSET) this.buildRigModel(scene);
    else this.buildModel(scene);
    this.buildBlob(scene);
  }

  /** Blender 小人：一个骨架、3 种材质、6 个动画 */
  buildRigModel(scene) {
    const g = (this.root = new THREE.Group());
    scene.add(g);
    const model = ASSET.scene;
    g.add(model);
    const bones = (this.bones = {});
    const meshes = [];
    model.traverse((o) => {
      if (o.isBone) bones[o.name] = o;
      if (o.isSkinnedMesh) meshes.push(o);
    });
    this.skinMats = [];
    for (const m of meshes) {
      const kind = m.material.name;
      if (kind === 'Face') {
        // 照片脸的贴图是上下颠倒存的，把脸的 UV 翻过来就对上了
        const uv = m.geometry.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
        m.material = this.faceMat = toon(0xffffff, { map: defaultFace() });
      } else if (kind === 'Skin') {
        m.material = toon(0xffd9b8);
        this.skinMats.push(m.material);
      } else {
        m.material = toon(0xffffff, { vertexColors: true });
      }
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      if (kind !== 'Face') addSkinnedOutline(m, 0.022);
    }

    // 武器挂右手、盾牌挂左手（位置用身体方向来写，换算到骨头里）
    g.updateMatrixWorld(true);
    const attach = (bone, pos, euler) => {
      const obj = new THREE.Group();
      const want = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(euler), new THREE.Vector3(1, 1, 1));
      new THREE.Matrix4().copy(bone.matrixWorld).invert().multiply(want).decompose(obj.position, obj.quaternion, obj.scale);
      bone.add(obj);
      return obj;
    };
    this.hold = attach(bones.hand_R, new THREE.Vector3(-0.34, 0.54, 0.02), new THREE.Euler(Math.PI / 2, 0, 0));
    this.shieldHold = attach(bones.arm_L, new THREE.Vector3(0.42, 0.67, 0.05), new THREE.Euler(0, 0, -Math.PI / 2));

    // 动画：基本动作分上下半身，挥打/弹弓只动上半身
    const clips = Object.fromEntries(ASSET.animations.map((c) => [c.name, c]));
    const mixer = (this.mixer = new THREE.AnimationMixer(model));
    this.base = {};
    for (const n of BASE_ANIMS) {
      const lo = mixer.clipAction(splitClip(clips[n], true));
      const up = mixer.clipAction(splitClip(clips[n], false));
      lo.play();
      up.play();
      this.base[n] = { lo, up, w: n === 'idle' ? 1 : 0 };
    }
    this.strike = {};
    for (const n of ['attack', 'shoot']) {
      const a = mixer.clipAction(splitClip(clips[n], false));
      a.timeScale = 0; // 由 attackT 直接控制播放到哪里
      a.play();
      this.strike[n] = a;
    }
    this.strikeW = 0;
  }

  buildModel(scene) {
    const g = (this.root = new THREE.Group());
    scene.add(g);
    const skin = 0xffd9b8, shirt = 0xff8a3d, pants = 0x3d6fd9, shoe = 0x4a2c1a;

    // 腿
    this.legs = [-0.13, 0.13].map((x) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.48, 0);
      const leg = part(new THREE.CapsuleGeometry(0.1, 0.22, 4, 8), pants);
      leg.position.y = -0.2;
      const foot = part(new THREE.SphereGeometry(0.13, 10, 8), shoe);
      foot.scale.set(1, 0.6, 1.4);
      foot.position.set(0, -0.42, 0.05);
      pivot.add(leg, foot);
      g.add(pivot);
      return pivot;
    });

    // 身体
    const torso = part(new THREE.CapsuleGeometry(0.26, 0.28, 6, 12), shirt);
    torso.position.y = 0.74;
    g.add(torso);
    const belly = part(new THREE.SphereGeometry(0.2, 12, 10), pants, { t: 0.02 });
    belly.scale.set(1.3, 0.8, 1.1);
    belly.position.set(0, 0.55, 0.04);
    g.add(belly);

    // 小背包
    const bag = part(new THREE.BoxGeometry(0.4, 0.42, 0.2), 0x59c26a);
    bag.position.set(0, 0.78, -0.3);
    g.add(bag);

    // 手臂
    this.arms = [-0.34, 0.34].map((x) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.92, 0);
      const arm = part(new THREE.CapsuleGeometry(0.08, 0.22, 4, 8), shirt);
      arm.position.y = -0.17;
      const hand = part(new THREE.SphereGeometry(0.1, 10, 8), skin);
      hand.position.y = -0.37;
      pivot.add(arm, hand);
      g.add(pivot);
      return pivot;
    });
    // 右手武器挂点
    this.hold = new THREE.Group();
    this.hold.position.set(0, -0.38, 0.02);
    this.hold.rotation.x = Math.PI / 2;
    this.arms[1].add(this.hold);
    // 左手盾牌挂点
    this.shieldHold = new THREE.Group();
    this.shieldHold.position.set(-0.08, -0.25, 0.05);
    this.shieldHold.rotation.z = Math.PI / 2;
    this.arms[0].add(this.shieldHold);

    // 大头
    const head = (this.head = new THREE.Group());
    head.position.y = 1.32;
    g.add(head);
    const skull = part(new THREE.SphereGeometry(0.44, 28, 20), skin, { t: 0.03 });
    head.add(skull);
    this.skinMats = [skull.material, ...this.arms.map((a) => a.children[1].material)];
    // 脸：球面前方的一块，贴上脸部图片
    const faceGeo = new THREE.SphereGeometry(0.445, 24, 16, Math.PI / 2 - 0.75, 1.5, Math.PI / 2 - 0.72, 1.4);
    this.faceMat = toon(0xffffff, { map: defaultFace() });
    head.add(new THREE.Mesh(faceGeo, this.faceMat));
    // 头发
    const hair = part(new THREE.SphereGeometry(0.47, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.4), 0x4a2c1a, { t: 0.03 });
    hair.rotation.x = -0.35;
    head.add(hair);
    const tuft = part(new THREE.ConeGeometry(0.08, 0.25, 8), 0x4a2c1a, { t: 0.02 });
    tuft.position.set(0.05, 0.47, 0.05);
    tuft.rotation.z = -0.4;
    head.add(tuft);
  }

  buildBlob(scene) {
    // 脚下的影子圈，帮助判断跳跃落点
    const blob = new THREE.Mesh(new THREE.CircleGeometry(0.4, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    this.blob = blob;
    scene.add(blob);
  }

  /** 把拍到的脸换上去 */
  setFace(texture) {
    this.faceMat.map = texture;
    this.faceMat.needsUpdate = true;
  }

  /** 头和手的肤色跟着照片走 */
  setSkin(hex) {
    for (const m of this.skinMats) m.color.set(hex);
  }

  equip(id) {
    if (!this.weapons.includes(id)) this.weapons.push(id);
    this.weapon = id;
    this.hold.clear();
    if (id !== 'fist') this.hold.add(buildWeaponMesh(id));
  }

  cycleWeapon() {
    const i = this.weapons.indexOf(this.weapon);
    this.equip(this.weapons[(i + 1) % this.weapons.length]);
  }

  giveShield() {
    this.hasShield = true;
    this.shieldHold.clear();
    this.shieldHold.add(buildShieldMesh());
  }

  spawn(p) {
    this.body.pos.copy(p);
    this.body.vel.set(0, 0, 0);
    this.hp = this.maxHp;
    this.invuln = 1.5;
    this.dead = false;
  }

  takeDamage(amount, from) {
    if (this.invuln > 0 || this.dead) return 0;
    if (this.hasShield) amount *= this.shieldMul ?? 0.5;
    this.hp = Math.max(0, this.hp - amount);
    this.invuln = 1;
    const dx = this.body.pos.x - from.x, dz = this.body.pos.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    this.body.vel.set((dx / d) * 8, 6, (dz / d) * 8);
    if (this.hp <= 0) this.dead = true;
    return amount;
  }

  heal(n) {
    this.hp = Math.min(this.maxHp, this.hp + n);
  }

  /** 朝向最近的敌人（手机上自动瞄准） */
  aimAt(target) {
    if (!target) return;
    this.facing = Math.atan2(target.x - this.body.pos.x, target.z - this.body.pos.z);
  }

  update(dt, input, camYaw, findTarget) {
    const b = this.body;
    const mv = input.getMove();
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    const dx = fx * mv.y + rx * mv.x, dz = fz * mv.y + rz * mv.x;
    const moving = Math.hypot(dx, dz) > 0.05;

    const accel = b.grounded ? 14 : 5;
    const k = Math.min(1, accel * dt);
    if (this.invuln < 0.75 || b.grounded) {
      b.vel.x += (dx * SPEED - b.vel.x) * k;
      b.vel.z += (dz * SPEED - b.vel.z) * k;
    }
    if (moving && this.attackT < 0) {
      const target = Math.atan2(dx, dz);
      let diff = target - this.facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.facing += diff * Math.min(1, 14 * dt);
    }

    // 跳跃（含二段跳）
    if (b.grounded) { this.coyote = 0.12; this.airJumps = 1; } else this.coyote -= dt;
    if (input.take('jump')) {
      if (this.coyote > 0) { b.vel.y = JUMP; this.coyote = 0; this.events.push('jump'); }
      else if (this.airJumps > 0) { b.vel.y = DOUBLE_JUMP; this.airJumps--; this.flip = 0; this.events.push('djump'); }
    }

    // 攻击
    this.attackCd -= dt;
    if (input.take('attack') && this.attackCd <= 0) {
      const w = WEAPONS[this.weapon];
      this.attackCd = w.cd;
      this.attackT = 0;
      this.pendingHit = true;
      this.events.push('swing');
      this.aimAt(findTarget(w.ranged ? 14 : w.range + 1.5));
    }

    // 两个子步骤，减少穿模
    const wasGrounded = b.grounded, fallV = b.vel.y;
    moveBody(b, dt / 2);
    moveBody(b, dt / 2);
    if (!wasGrounded && b.grounded && fallV < -5) this.events.push('land');

    this.invuln = Math.max(0, this.invuln - dt);
    this.animate(dt, moving);
  }

  animate(dt, moving) {
    const b = this.body;
    this.root.position.copy(b.pos);
    this.root.rotation.set(0, this.facing, 0);
    this.root.visible = this.invuln <= 0 || Math.floor(this.invuln * 12) % 2 === 0;
    // 二段跳转圈
    if (this.flip < 1) {
      this.flip += dt * 2.6;
      this.root.rotation.y += Math.min(this.flip, 1) * Math.PI * 2;
    }
    if (this.attackT >= 0) {
      const w = WEAPONS[this.weapon];
      this.attackT += dt / Math.min(w.cd, 0.4);
      if (this.attackT >= 1) this.attackT = -1;
    }
    if (this.mixer) this.animateRig(dt, moving);
    else this.animateSimple(dt, moving);

    this.blob.position.set(b.pos.x, this.groundY + 0.03, b.pos.z);
    const hgt = Math.max(0, b.pos.y - this.groundY);
    this.blob.scale.setScalar(Math.max(0.4, 1 - hgt * 0.12));
  }

  /** Blender 小人：按状态平滑切换动画权重 */
  animateRig(dt, moving) {
    const b = this.body;
    const state = this.celebrate ? 'celebrate' : !b.grounded ? 'jump' : moving ? 'run' : 'idle';
    const k = 1 - Math.exp(-dt * 12);
    const attacking = this.attackT >= 0 && !this.celebrate;
    this.strikeW += ((attacking ? 1 : 0) - this.strikeW) * (1 - Math.exp(-dt * (attacking ? 40 : 10)));
    const ranged = WEAPONS[this.weapon].ranged;
    if (attacking) {
      this.lastStrike = ranged ? 'shoot' : 'attack';
      const a = this.strike[this.lastStrike];
      a.time = Math.min(this.attackT, 0.999) * a.getClip().duration;
    }
    for (const n of BASE_ANIMS) {
      const s = this.base[n];
      s.w += ((n === state ? 1 : 0) - s.w) * k;
      s.lo.setEffectiveWeight(s.w);
      s.up.setEffectiveWeight(s.w * (1 - this.strikeW));
    }
    for (const n in this.strike) this.strike[n].setEffectiveWeight(n === (this.lastStrike ?? 'attack') ? this.strikeW : 0);
    // 跑步速度跟着实际移动速度
    const sp = Math.hypot(b.vel.x, b.vel.z);
    this.base.run.lo.timeScale = this.base.run.up.timeScale = THREE.MathUtils.clamp(sp / SPEED, 0.6, 1.25);
    this.mixer.update(dt);
  }

  /** 原本的简易小人动画（模型载入失败时用） */
  animateSimple(dt, moving) {
    const b = this.body;
    if (moving && b.grounded) this.walkT += dt * 11;
    else this.walkT *= 0.9;
    const s = Math.sin(this.walkT);
    this.legs[0].rotation.x = s * 0.7;
    this.legs[1].rotation.x = -s * 0.7;
    this.arms[0].rotation.x = -s * 0.6;
    this.head.position.y = 1.32 + Math.abs(Math.cos(this.walkT)) * 0.04;

    if (!b.grounded) {
      this.legs[0].rotation.x = -0.5;
      this.legs[1].rotation.x = 0.3;
      this.arms[0].rotation.x = -2.4;
    }

    if (this.celebrate) {
      // 过关庆祝：双手举高挥舞、原地跳
      this.celebT = (this.celebT ?? 0) + dt;
      this.arms[0].rotation.x = this.arms[1].rotation.x = -2.9;
      this.arms[0].rotation.z = -0.3 + Math.sin(this.celebT * 10) * 0.25;
      this.arms[1].rotation.z = 0.3 - Math.sin(this.celebT * 10) * 0.25;
      this.root.position.y += Math.abs(Math.sin(this.celebT * 5)) * 0.35;
      this.legs[0].rotation.x = this.legs[1].rotation.x = 0;
      return;
    }
    if (this.attackT >= 0) {
      const w = WEAPONS[this.weapon];
      const p = Math.min(this.attackT, 1);
      if (w.ranged) this.arms[1].rotation.x = -Math.PI / 2 - Math.sin(p * Math.PI) * 0.3;
      else {
        const e = 1 - Math.pow(1 - p, 3);
        this.arms[1].rotation.x = -2.9 + e * 2.7;
      }
    } else {
      this.arms[1].rotation.x = this.weapon === 'slingshot' ? -0.4 : s * 0.6;
    }
    // 盾牌举在身前
    this.arms[0].rotation.z = this.hasShield ? -0.2 : 0;
  }
}
