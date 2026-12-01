import { WEAPONS } from './items.js';

// 存档：保存在浏览器 localStorage，关掉网页再打开还在
const KEY = 'miniworld-save-v1';
export const MAX_WEAPON_LV = 5;
export const MAX_SHIELD_LV = 3;

const fresh = () => ({
  totalXp: 0, // 累积经验 → 决定人物等级
  stars: 0, // 可花费的星星 → 升级武器装备
  weapons: ['fist'],
  weaponLv: { fist: 1, toothpick: 1, eraser: 1, slingshot: 1 },
  equipped: 'fist',
  shield: false,
  shieldLv: 1,
  cleared: {},
  best: {},
});

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && typeof raw === 'object') {
      const s = { ...fresh(), ...raw };
      s.weaponLv = { ...fresh().weaponLv, ...raw.weaponLv };
      return s;
    }
  } catch {}
  return fresh();
}

export const save = load();

export function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch {}
}

export function resetSave() {
  Object.assign(save, fresh());
  persist();
}

// ---------- 人物等级 ----------
/** 到达第 L 级需要的累积经验：Lv2=60, Lv3=180, Lv4=360, Lv5=600 … */
export const xpFor = (L) => 30 * (L - 1) * L;

export function levelFromXp(x = save.totalXp) {
  let L = 1;
  while (x >= xpFor(L + 1)) L++;
  return L;
}

export const maxHpFor = (L) => Math.min(20, 10 + 2 * (L - 1));

/** 加经验，返回升了几级 */
export function addXp(n) {
  const before = levelFromXp();
  save.totalXp += n;
  save.stars += n;
  persist();
  return levelFromXp() - before;
}

// ---------- 武器与装备 ----------
export function weaponStats(id) {
  const base = WEAPONS[id];
  const lv = save.weaponLv[id] ?? 1;
  return { ...base, id, lv, dmg: base.dmg + (lv - 1) * base.dmgUp };
}

export const weaponCost = (lv) => 30 * lv;
export const shieldCost = (lv) => 50 * lv;

/** 盾牌受伤倍率：Lv1 减伤 50%，每级再多 10% */
export const shieldMul = (lv = save.shieldLv) => 1 - (0.5 + 0.1 * (lv - 1));

export function upgradeWeapon(id) {
  const lv = save.weaponLv[id];
  if (!save.weapons.includes(id) || lv >= MAX_WEAPON_LV || save.stars < weaponCost(lv)) return false;
  save.stars -= weaponCost(lv);
  save.weaponLv[id] = lv + 1;
  persist();
  return true;
}

export function upgradeShield() {
  const lv = save.shieldLv;
  if (!save.shield || lv >= MAX_SHIELD_LV || save.stars < shieldCost(lv)) return false;
  save.stars -= shieldCost(lv);
  save.shieldLv = lv + 1;
  persist();
  return true;
}
