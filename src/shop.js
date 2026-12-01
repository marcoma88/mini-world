import { WEAPONS } from './items.js';
import {
  save, levelFromXp, xpFor, maxHpFor, weaponStats, weaponCost, shieldCost, shieldMul,
  upgradeWeapon, upgradeShield, resetSave, MAX_WEAPON_LV, MAX_SHIELD_LV,
} from './progress.js';

// 升级工坊：用星星 ⭐ 升级武器和盾牌
const ORDER = ['fist', 'toothpick', 'eraser', 'slingshot'];

export function openShop(onClose) {
  const el = document.getElementById('shop');

  const render = () => {
    const L = levelFromXp();
    const cur = save.totalXp - xpFor(L), need = xpFor(L + 1) - xpFor(L);
    let cards = '';
    for (const id of ORDER) {
      const w = weaponStats(id);
      if (!save.weapons.includes(id)) {
        cards += `<div class="card locked"><div class="c-icon">${WEAPONS[id].icon}</div><div class="c-body">
          <b>🔒 ${w.name}</b><small>在关卡里找到它就能解锁</small></div></div>`;
        continue;
      }
      const max = w.lv >= MAX_WEAPON_LV, cost = weaponCost(w.lv);
      cards += `<div class="card"><div class="c-icon">${w.icon}</div><div class="c-body">
        <b>${w.name} <span class="lv">Lv${w.lv}</span></b>
        <small>攻击力 ${w.dmg}${max ? '（已满级）' : ` → <em>${w.dmg + w.dmgUp}</em>`}</small></div>
        <button class="up" data-w="${id}" ${max || save.stars < cost ? 'disabled' : ''}>${max ? 'MAX' : `升级 ⭐${cost}`}</button></div>`;
    }
    if (save.shield) {
      const lv = save.shieldLv, max = lv >= MAX_SHIELD_LV, cost = shieldCost(lv);
      const pct = (l) => Math.round((1 - shieldMul(l)) * 100);
      cards += `<div class="card"><div class="c-icon">🛡️</div><div class="c-body">
        <b>瓶盖盾牌 <span class="lv">Lv${lv}</span></b>
        <small>减伤 ${pct(lv)}%${max ? '（已满级）' : ` → <em>${pct(lv + 1)}%</em>`}</small></div>
        <button class="up" data-s="1" ${max || save.stars < cost ? 'disabled' : ''}>${max ? 'MAX' : `升级 ⭐${cost}`}</button></div>`;
    } else {
      cards += `<div class="card locked"><div class="c-icon">🛡️</div><div class="c-body"><b>🔒 瓶盖盾牌</b><small>在关卡里找到它就能解锁</small></div></div>`;
    }

    el.innerHTML = `<div class="shop-box">
      <h3>🔧 升级工坊</h3>
      <div class="shop-stats">
        <span class="badge">Lv ${L}</span>
        <div class="bar"><div style="width:${Math.min(100, (cur / need) * 100)}%"></div></div>
        <span>${cur}/${need}</span>
      </div>
      <div class="shop-sub">生命上限 ❤️×${maxHpFor(L) / 2} · 下一级 ❤️×${maxHpFor(L + 1) / 2}　｜　可用 <b>⭐ ${save.stars}</b></div>
      <div class="cards">${cards}</div>
      <div class="shop-foot">
        <button id="shop-reset" class="link">重置进度</button>
        <button id="shop-close" class="big-btn">完成</button>
      </div></div>`;
  };

  el.onclick = (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.w) upgradeWeapon(t.dataset.w);
    else if (t.dataset.s) upgradeShield();
    else if (t.id === 'shop-reset') {
      if (!confirm('确定要清除所有等级、星星和武器吗？')) return;
      resetSave();
    } else if (t.id === 'shop-close') {
      el.style.display = 'none';
      onClose?.();
      return;
    }
    render();
  };

  render();
  el.style.display = 'flex';
}
