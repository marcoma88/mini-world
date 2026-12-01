// 键盘 + 鼠标 + 手机触控（左半屏虚拟摇杆、右半屏拖动转镜头、按钮）

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.joy = null;
    this.drags = new Map();
    this.cam = { x: 0, y: 0 };
    this.flags = { jump: false, attack: false, swap: false };

    this.joyBase = document.getElementById('joy');
    this.joyKnob = document.getElementById('joy-knob');

    addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.repeat) return;
      if (e.code === 'Space') { this.flags.jump = true; e.preventDefault(); }
      if (e.code === 'KeyJ' || e.code === 'KeyF') this.flags.attack = true;
      if (e.code === 'KeyQ' || e.code === 'KeyE') this.flags.swap = true;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointerdown', (e) => {
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      if (e.pointerType !== 'mouse' && e.clientX < innerWidth * 0.45 && !this.joy) {
        this.joy = { id: e.pointerId, sx: e.clientX, sy: e.clientY, dx: 0, dy: 0 };
        this.joyBase.style.display = 'block';
        this.joyBase.style.left = e.clientX + 'px';
        this.joyBase.style.top = e.clientY + 'px';
        this.joyKnob.style.transform = 'translate(-50%,-50%)';
      } else {
        this.drags.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0, mouse: e.pointerType === 'mouse' });
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.joy && this.joy.id === e.pointerId) {
        let dx = e.clientX - this.joy.sx, dy = e.clientY - this.joy.sy;
        const d = Math.hypot(dx, dy), max = 55;
        if (d > max) { dx *= max / d; dy *= max / d; }
        this.joy.dx = dx / max;
        this.joy.dy = dy / max;
        this.joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        return;
      }
      const d = this.drags.get(e.pointerId);
      if (!d) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      d.x = e.clientX; d.y = e.clientY;
      d.moved += Math.abs(dx) + Math.abs(dy);
      this.cam.x += dx;
      this.cam.y += dy;
    });
    const end = (e) => {
      if (this.joy && this.joy.id === e.pointerId) {
        this.joy = null;
        this.joyBase.style.display = 'none';
        return;
      }
      const d = this.drags.get(e.pointerId);
      if (d && d.mouse && d.moved < 6 && e.type === 'pointerup') this.flags.attack = true;
      this.drags.delete(e.pointerId);
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    const bind = (id, flag) => {
      const el = document.getElementById(id);
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.flags[flag] = true; });
    };
    bind('btn-jump', 'jump');
    bind('btn-attack', 'attack');
    bind('btn-swap', 'swap');
  }

  /** 移动方向：x 向右，y 向前，长度 ≤ 1 */
  getMove() {
    const k = this.keys;
    let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (this.joy) { x += this.joy.dx; y -= this.joy.dy; }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  }

  takeCam() {
    const c = { ...this.cam };
    this.cam.x = this.cam.y = 0;
    return c;
  }

  take(flag) {
    const v = this.flags[flag];
    this.flags[flag] = false;
    return v;
  }
}
