import * as THREE from 'three';
import { buildDeskLevel } from './world.js';
import { buildPhotoLevel, loadPhotoLevel } from './photoLevel.js';
import { openScanner } from './scan.js';
import { Player } from './player.js';
import { Insect, separate } from './insects.js';
import { Pickup, WEAPONS, PICKUP_INFO } from './items.js';
import { Input } from './input.js';
import { FX } from './fx.js';
import { hud } from './hud.js';
import { groundHeightAt, pointInside } from './physics.js';
import { save, persist, addXp, levelFromXp, xpFor, maxHpFor, weaponStats, shieldMul } from './progress.js';
import { openShop } from './shop.js';
import { loadSavedFace, faceTexture, openFaceEditor } from './face.js';
import { defaultFace } from './player.js';
import { createPost, Motes } from './post.js';
import { sfx, initAudio, playMusic, setMuted, isMuted } from './audio.js';

// ---------- 基础 ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 600);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post?.setSize(innerWidth, innerHeight);
});
let post = null;

// 选哪一关：书桌（第 1 关）或用照片生成的关卡
const photoData = loadPhotoLevel();
const wantPhoto = localStorage.getItem('miniworld-level') === 'photo' && photoData;
const LEVEL = wantPhoto ? buildPhotoLevel(scene, photoData) : buildDeskLevel(scene);
post = createPost(renderer, scene, camera);
const motes = new Motes(scene);
const player = new Player(scene);
// 从存档读取：等级 → 生命上限，已拥有的武器、盾牌、等级
function applySave() {
  player.maxHp = maxHpFor(levelFromXp());
  player.weapons = [...save.weapons];
  player.equip(save.weapons.includes(save.equipped) ? save.equipped : 'fist');
  player.hasShield = false;
  player.shieldHold.clear();
  if (save.shield) player.giveShield();
  player.shieldMul = shieldMul();
}
applySave();
player.facing = LEVEL.facing;
player.spawn(LEVEL.spawn);
const insects = LEVEL.insects.map((d) => new Insect(scene, d.type, d.pos, d.leash));
const pickups = LEVEL.pickups.map((d) => new Pickup(scene, d.kind, d.pos));
const input = new Input(renderer.domElement);
const fx = new FX(scene, camera);
const projectiles = [];

const game = {
  state: 'menu',
  xp: 0,
  checkpoint: LEVEL.spawn.clone(),
  bossSeen: false,
  deadT: 0,
  startTime: 0,
  lastHp: player.hp,
  startLevel: levelFromXp(),
  hitstop: 0, // 打中时画面短暂停顿
  trauma: 0, // 镜头震动强度
  bossState: 'idle',
};
const boss = insects.find((i) => i.def.boss);
const cam = { yaw: LEVEL.camYaw, pitch: innerWidth < innerHeight ? 0.55 : 0.38, target: new THREE.Vector3() };

const aliveCount = () => insects.filter((i) => !i.dead).length;
function refreshHud() {
  hud.hearts(player.hp, player.maxHp);
  const L = levelFromXp();
  hud.level(L, save.totalXp - xpFor(L), xpFor(L + 1) - xpFor(L), save.stars);
  hud.weapon(weaponStats(player.weapon), player.weapons.length, player.hasShield);
  hud.bugs(aliveCount());
}
refreshHud();

// ---------- 战斗 ----------
function findTarget(range) {
  let best = null, bd = Infinity;
  const p = player.body.pos;
  for (const ins of insects) {
    if (ins.dead || Math.abs(ins.pos.y - p.y) > 1.6) continue;
    const d = Math.hypot(ins.pos.x - p.x, ins.pos.z - p.z) - ins.r;
    if (d < range && d < bd) { bd = d; best = ins; }
  }
  return best;
}

function damageInsect(ins, dmg, from, knock) {
  const top = ins.pos.clone();
  top.y += ins.r * 1.6;
  fx.number(top, String(dmg), dmg >= 6 ? 'big' : '');
  fx.burst(top, 0xffffff, 5, 0.08, 4);
  const killed = ins.hit(dmg, from, knock);
  if (!killed) {
    (dmg >= 5 ? sfx.bigHit : sfx.hit)();
    game.hitstop = Math.max(game.hitstop, dmg >= 5 ? 0.08 : 0.045);
    game.trauma = Math.min(1, game.trauma + (dmg >= 5 ? 0.25 : 0.1));
  }
  if (killed) {
    const boss_ = ins.def.boss;
    (boss_ ? sfx.bossKill : sfx.kill)();
    game.hitstop = boss_ ? 0.4 : 0.1;
    game.trauma = Math.min(1, game.trauma + (boss_ ? 1 : 0.3));
    fx.ring(ins.pos, 0xffffff, boss_ ? 7 : 2.5);
    fx.burst(top, 0xffe14a, boss_ ? 30 : 8, 0.1, boss_ ? 10 : 6);
    game.xp += ins.def.xp;
    if (addXp(ins.def.xp) > 0) levelUp();
    fx.burst(top, ins.type === 'ladybug' ? 0xe8302a : ins.type === 'beetle' ? 0x2f4a3a : 0x5a2f1c, ins.def.boss ? 40 : 16, ins.def.boss ? 0.3 : 0.15, ins.def.boss ? 9 : 5);
    setTimeout(() => fx.number(top, `+${ins.def.xp} 经验`, 'xp'), 150);
    if (ins.def.boss) { hud.boss(false); hud.toast('🏆 打败了独角仙大王！', 2500); }
    refreshHud();
    if (aliveCount() === 0) winLevel();
  }
}

function levelUp() {
  const L = levelFromXp();
  player.maxHp = maxHpFor(L);
  player.hp = player.maxHp;
  game.lastHp = player.hp;
  const head = player.body.pos.clone();
  head.y += 2.2;
  fx.burst(head, 0xffe14a, 30, 0.12, 7);
  fx.ring(player.body.pos, 0xffe14a, 4);
  setTimeout(sfx.levelUp, 250);
  fx.number(head, `升级！Lv${L}`, 'big');
  hud.toast(`🎉 升到 Lv${L}！生命上限 ❤️×${player.maxHp / 2}，生命全满`, 2600);
}

function meleeHit() {
  const w = weaponStats(player.weapon);
  const p = player.body.pos;
  const fx_ = Math.sin(player.facing), fz = Math.cos(player.facing);
  let any = false;
  for (const ins of insects) {
    if (ins.dead || Math.abs(ins.pos.y - p.y) > 1.6) continue;
    const dx = ins.pos.x - p.x, dz = ins.pos.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist - ins.r > w.range) continue;
    const dot = dist > 0.01 ? (dx * fx_ + dz * fz) / dist : 1;
    if (dot < w.arc && dist > ins.r + 0.4) continue;
    damageInsect(ins, w.dmg, p, w.knock ?? 5);
    any = true;
  }
  if (any && player.weapon === 'eraser') {
    const s = p.clone().add(new THREE.Vector3(fx_ * 1.6, 0.2, fz * 1.6));
    fx.burst(s, 0xff8fb1, 12, 0.12, 6);
  }
}

function fireProjectile() {
  const w = weaponStats(player.weapon);
  const origin = new THREE.Vector3();
  player.hold.getWorldPosition(origin);
  origin.y += 0.3;
  const t = findTarget(14);
  let dir;
  if (t) {
    dir = t.pos.clone();
    dir.y += t.r * 0.7;
    dir.sub(origin).normalize();
  } else {
    dir = new THREE.Vector3(Math.sin(player.facing), 0.05, Math.cos(player.facing));
  }
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshToonMaterial({ color: 0xc8d0d8 }));
  m.position.copy(origin);
  scene.add(m);
  sfx.shoot();
  projectiles.push({ m, vel: dir.multiplyScalar(w.speed), life: 1.2, dmg: w.dmg });
}

function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const pr = projectiles[i];
    pr.life -= dt;
    pr.vel.y -= 3 * dt;
    pr.m.position.addScaledVector(pr.vel, dt);
    let done = pr.life <= 0 || pointInside(pr.m.position.x, pr.m.position.y, pr.m.position.z);
    if (!done) {
      for (const ins of insects) {
        if (ins.dead) continue;
        const c = ins.pos.clone();
        c.y += ins.r * 0.6;
        if (c.distanceTo(pr.m.position) < ins.r + 0.25) {
          damageInsect(ins, pr.dmg, pr.m.position, 3);
          done = true;
          break;
        }
      }
    }
    if (done) {
      fx.burst(pr.m.position, 0xc8d0d8, 4, 0.06, 3);
      scene.remove(pr.m);
      projectiles.splice(i, 1);
    }
  }
}

// ---------- 道具 ----------
function updatePickups(dt) {
  const p = player.body.pos;
  for (const pk of pickups) {
    if (pk.taken) continue;
    pk.update(dt);
    const d = Math.hypot(pk.root.position.x - p.x, pk.root.position.z - p.z);
    if (d > 1.1 || Math.abs(pk.root.position.y - p.y) > 1.5) continue;
    if (pk.kind === 'crumb') {
      if (player.hp >= player.maxHp) continue;
      player.heal(2);
      sfx.heal();
      hud.toast(PICKUP_INFO.crumb);
    } else {
      const owned = pk.kind === 'shield' ? save.shield : save.weapons.includes(pk.kind);
      if (pk.kind === 'shield') { save.shield = true; player.giveShield(); }
      else {
        if (!owned) save.weapons.push(pk.kind);
        player.equip(pk.kind);
        save.equipped = pk.kind;
      }
      if (owned) {
        save.stars += 10;
        hud.toast(`已经拥有这个装备了，奖励 ⭐10`);
      } else hud.toast(PICKUP_INFO[pk.kind]);
      sfx.pickup();
      persist();
    }
    pk.take();
    fx.burst(pk.root.position.clone().setY(pk.root.position.y + 1), 0xfff27a, 18, 0.1, 5);
    game.lastHp = player.hp;
    refreshHud();
  }
}

function winLevel() {
  game.state = 'win';
  playMusic(null);
  setTimeout(sfx.win, 700);
  const s = Math.round((performance.now() - game.startTime) / 1000);
  const fmt = (t) => `${Math.floor(t / 60)} 分 ${t % 60} 秒`;
  const prevBest = save.best[LEVEL.id];
  save.cleared[LEVEL.id] = true;
  if (!prevBest || s < prevBest) save.best[LEVEL.id] = s;
  persist();
  const L = levelFromXp();
  setTimeout(() => hud.win({
    xp: game.xp,
    time: fmt(s) + (!prevBest || s < prevBest ? ' 🏅新纪录' : ''),
    best: prevBest ? fmt(Math.min(prevBest, s)) : '',
    level: L,
    levelsGained: L - game.startLevel,
  }), 1200);
}

// ---------- 镜头 ----------
function updateCamera(dt, menu) {
  const c = input.takeCam();
  if (menu) cam.yaw += dt * 0.15;
  else if (game.state === 'win') {
    // 过关时镜头转到正面，看到自己的脸
    let d = player.facing - cam.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    cam.yaw += d * Math.min(1, 2 * dt);
    cam.pitch += (0.15 - cam.pitch) * Math.min(1, 2 * dt);
  } else {
    cam.yaw -= c.x * 0.006;
    cam.pitch = THREE.MathUtils.clamp(cam.pitch + c.y * 0.004, -0.1, 1.25);
  }
  const dist = game.state === 'win' ? 4 : innerWidth < innerHeight ? 8.5 : 7;
  const want = player.body.pos.clone();
  want.y += 1.3;
  cam.target.lerp(want, 1 - Math.exp(-14 * dt));
  const pos = new THREE.Vector3(
    Math.sin(cam.yaw) * Math.cos(cam.pitch),
    Math.sin(cam.pitch),
    Math.cos(cam.yaw) * Math.cos(cam.pitch),
  ).multiplyScalar(dist).add(cam.target);
  pos.y = Math.max(pos.y, 0.4);
  camBase.lerp(pos, 1 - Math.exp(-12 * dt));
  // 镜头震动（强度平方，小震轻、大震重）
  game.trauma = Math.max(0, game.trauma - dt * 1.8);
  const s = game.trauma * game.trauma * 0.5;
  shake.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
  camera.position.copy(camBase).add(shake);
  camera.lookAt(lookTmp.copy(cam.target).addScaledVector(shake, 0.5));
  // 移轴模糊的清晰带跟着小人走
  if (post) {
    lookTmp.copy(cam.target).project(camera);
    const fy = THREE.MathUtils.clamp(lookTmp.y * 0.5 + 0.5, 0.25, 0.75);
    const u = post.mini.uniforms.focusY;
    u.value += (fy - u.value) * Math.min(1, 6 * dt);
  }
}
const camBase = camera.position.clone();
const shake = new THREE.Vector3();
const lookTmp = new THREE.Vector3();

// ---------- 主循环 ----------
let lastT = performance.now();
function tick() {
  requestAnimationFrame(tick);
  const now = performance.now();
  const dt = Math.min((now - lastT) / 1000, 1 / 30);
  lastT = now;
  frame(dt);
}
function frame(realDt) {
  // 打击停顿：打中时游戏几乎暂停一瞬间，打击感更强
  let dt = realDt;
  if (game.hitstop > 0) { game.hitstop -= realDt; dt = realDt * 0.05; }

  if (game.state === 'play') {
    if (input.take('swap') && player.weapons.length > 1) {
      player.cycleWeapon();
      save.equipped = player.weapon;
      persist();
      refreshHud();
      hud.toast(`切换到【${WEAPONS[player.weapon].name}】`, 1000);
    }

    if (!player.dead) {
      player.update(dt, input, cam.yaw, (r) => findTarget(r)?.pos);
      for (const e of player.events) {
        if (e === 'jump') { sfx.jump(); fx.dust(player.body.pos, 6); }
        else if (e === 'djump') { sfx.djump(); fx.burst(player.body.pos.clone().setY(player.body.pos.y + 0.5), 0xfff6c0, 10, 0.08, 4, 2); }
        else if (e === 'land') { sfx.land(); fx.dust(player.body.pos, 10); }
        else if (e === 'swing') {
          if (player.weapon === 'eraser') sfx.heavySwing();
          else if (player.weapon !== 'slingshot') sfx.swing();
        }
      }
      player.events.length = 0;
      if (player.pendingHit && player.attackT >= (WEAPONS[player.weapon].ranged ? 0.25 : 0.4)) {
        player.pendingHit = false;
        if (WEAPONS[player.weapon].ranged) fireProjectile();
        else meleeHit();
      }
    } else {
      player.animate(dt, false);
    }
    player.groundY = groundHeightAt(player.body.pos.x, player.body.pos.z, 0.1, player.body.pos.y + 0.05);
    if (player.groundY === -Infinity) player.groundY = -40;

    for (const ins of insects) ins.update(dt, player);
    separate(insects);
    updateProjectiles(dt);
    updatePickups(dt);

    // 受伤反馈
    if (player.hp < game.lastHp) {
      const head = player.body.pos.clone();
      head.y += 2;
      fx.number(head, `-${+(game.lastHp - player.hp).toFixed(1)}`, 'hurt');
      hud.hurt();
      sfx.hurt();
      game.trauma = Math.min(1, game.trauma + 0.45);
      refreshHud();
    }
    game.lastHp = player.hp;

    // 掉下桌子
    if (player.body.pos.y < -15) {
      player.body.pos.copy(game.checkpoint);
      player.body.vel.set(0, 0, 0);
      player.hp = Math.max(1, player.hp - 2);
      player.invuln = 1.5;
      game.lastHp = player.hp;
      refreshHud();
      hud.toast('哎呀，掉下桌子了！扣 1 颗心');
      sfx.hurt();
    }

    // 被打倒
    if (player.dead) {
      game.deadT += dt;
      if (game.deadT > 1.2) {
        game.deadT = 0;
        player.spawn(game.checkpoint);
        game.lastHp = player.hp;
        refreshHud();
        hud.toast('被打倒了…在检查点复活！');
      }
    }

    // 进入 Boss 区
    if (!game.bossSeen && LEVEL.bossTrigger(player.body.pos)) {
      game.bossSeen = true;
      game.checkpoint.copy(LEVEL.checkpoint);
      hud.toast('⚠️ 独角仙大王出现了！小心它的冲撞！', 3000);
      sfx.bossAppear();
      game.trauma = 0.6;
      playMusic('boss');
    }
    if (game.bossSeen && !boss.dead) hud.boss(true, boss.hp / boss.def.hp, boss.def.name);
    // Boss 准备冲撞：音效 + 轻微震动提醒
    if (boss.state === 'windup' && game.bossState !== 'windup') { sfx.charge(); game.trauma = Math.max(game.trauma, 0.3); }
    if (boss.state === 'charge' && player.body.grounded && Math.random() < 0.3) fx.dust(boss.pos, 3);
    game.bossState = boss.state;
    if (boss.dead && game.bossSeen && aliveCount() > 0) playMusic('field');
  } else if (game.state === 'menu') {
    player.animate(dt, false);
  } else if (game.state === 'win') {
    player.celebrate = true;
    player.animate(dt, false);
  }

  fx.update(dt);
  motes.update(realDt);
  updateCamera(realDt, game.state === 'menu');
  post.render();
}
tick();

document.getElementById('btn-start').addEventListener('click', () => {
  document.getElementById('start').style.display = 'none';
  game.state = 'play';
  game.startTime = performance.now();
  cam.yaw = LEVEL.camYaw;
  hud.toast('先去捡起前面发光的【牙签剑】！', 3000);
  initAudio();
  playMusic('field');
});
// 静音按钮
const muteBtn = document.getElementById('btn-mute');
const showMute = () => (muteBtn.textContent = isMuted() ? '🔇' : '🔊');
showMute();
muteBtn.addEventListener('click', () => {
  initAudio();
  setMuted(!isMuted());
  showMute();
  if (!isMuted()) sfx.click();
});

document.getElementById('btn-again').addEventListener('click', () => location.reload());

function showStartStats() {
  const L = levelFromXp();
  document.getElementById('start-stats').textContent =
    save.totalXp > 0 ? `Lv${L} · ⭐${save.stars} · 武器 ${save.weapons.length} 件${save.cleared[LEVEL.id] ? ' · 本关已通关 ✅' : ''}` : '';
}
showStartStats();
const afterShop = () => {
  applySave();
  player.hp = player.maxHp;
  game.lastHp = player.hp;
  refreshHud();
  showStartStats();
};
// ---------- 我的脸 ----------
const DEFAULT_SKIN = '#ffd9b8';
async function applyFace(f) {
  const btn = document.getElementById('btn-face');
  if (f) {
    player.setFace(await faceTexture(f.img));
    player.setSkin(new THREE.Color().setStyle(f.skin));
    btn.innerHTML = `<img src="${f.img}" alt="" />换一张脸`;
  } else {
    player.setFace(defaultFace());
    player.setSkin(DEFAULT_SKIN);
    btn.textContent = '📸 拍我的脸';
  }
}
applyFace(loadSavedFace());
document.getElementById('btn-face').addEventListener('click', () =>
  openFaceEditor(async (f) => {
    await applyFace(f);
    hud.toast(f ? '😎 这就是你！开始冒险吧' : '已换回卡通脸');
    cam.yaw = player.facing; // 菜单镜头先转到正面
  }),
);

// ---------- 关卡选择 / 拍环境 ----------
document.getElementById('start-level').textContent = LEVEL.name;
if (LEVEL.id === 'photo') {
  document.getElementById('start-intro').innerHTML =
    '你的照片变成了一个巨大的世界！<br />爬上巨大的物件寻找武器，<br />打败所有虫子和 <b>独角仙大王</b>！';
}
const lvlBtn = document.getElementById('btn-level');
if (photoData) {
  lvlBtn.hidden = false;
  lvlBtn.textContent = LEVEL.id === 'photo' ? '🏠 回到第 1 关' : '🌍 玩我的照片关卡';
  lvlBtn.addEventListener('click', () => {
    localStorage.setItem('miniworld-level', LEVEL.id === 'photo' ? 'desk' : 'photo');
    location.reload();
  });
}
document.getElementById('btn-scan').addEventListener('click', () => openScanner());

document.getElementById('btn-shop-start').addEventListener('click', () => openShop(afterShop));
document.getElementById('btn-shop-win').addEventListener('click', () => openShop(afterShop));

// 方便调试
window.__game = { game, player, insects, pickups, cam, save, frame, LEVEL };
