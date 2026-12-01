// 屏幕上的界面：生命、经验、武器、剩余虫子、Boss 血条、提示

const $ = (id) => document.getElementById(id);

export const hud = {
  hearts(hp, max) {
    let html = '';
    for (let i = 0; i < max / 2; i++) {
      const v = hp - i * 2;
      html += `<span class="heart ${v >= 2 ? 'full' : v > 0 ? 'half' : 'empty'}"></span>`;
    }
    $('hearts').innerHTML = html;
  },
  level(L, cur, need, stars) {
    $('xp').innerHTML = `<span class="badge">Lv${L}</span><div class="bar"><div style="width:${Math.min(100, (cur / need) * 100)}%"></div></div><span>⭐${stars}</span>`;
  },
  weapon(w, count, shield) {
    $('weapon').innerHTML = `<span class="wicon">${w.icon}</span>${w.name} Lv${w.lv}${shield ? ' <span class="wicon">🛡️</span>' : ''}`;
    $('btn-swap').style.visibility = count > 1 ? 'visible' : 'hidden';
    $('btn-swap').textContent = w.icon;
  },
  bugs(n) { $('bugs').textContent = `🐜 剩余虫子 ${n}`; },
  boss(show, frac = 1, name = '') {
    $('boss').style.display = show ? 'block' : 'none';
    if (show) {
      $('boss-name').textContent = name;
      $('boss-fill').style.width = `${Math.max(0, frac) * 100}%`;
    }
  },
  toast(msg, ms = 2200) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._t);
    this._t = setTimeout(() => el.classList.remove('show'), ms);
  },
  hurt() {
    const el = $('hurt');
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
  },
  win({ xp, time, best, level, levelsGained }) {
    $('win-xp').textContent = xp;
    $('win-stars').textContent = xp;
    $('win-time').textContent = time;
    $('win-best').textContent = best ? `（最佳 ${best}）` : '';
    $('win-lv').textContent = `Lv${level}`;
    $('win-lvup').textContent = levelsGained > 0 ? `⬆ 这一局升了 ${levelsGained} 级！` : '';
    $('win').style.display = 'flex';
  },
};
