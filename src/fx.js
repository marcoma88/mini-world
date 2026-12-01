import * as THREE from 'three';

// 粒子爆炸 + 浮动伤害数字
export class FX {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.parts = [];
    this.rings = [];
    this.nums = [];
    this.layer = document.getElementById('floaters');
    this.geo = new THREE.SphereGeometry(1, 6, 4);
  }

  burst(pos, color, count = 14, size = 0.15, power = 5, gravity = 15) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color }));
      m.position.copy(pos);
      m.scale.setScalar(size * (0.6 + Math.random() * 0.8));
      const v = new THREE.Vector3((Math.random() - 0.5) * power, Math.random() * power, (Math.random() - 0.5) * power);
      this.scene.add(m);
      this.parts.push({ m, v, g: gravity, life: 0.6 + Math.random() * 0.4, s0: m.scale.x });
    }
  }

  /** 地面扩散的冲击波圈 */
  ring(pos, color = 0xffffff, size = 2.5) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 1, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.copy(pos);
    m.position.y += 0.05;
    this.scene.add(m);
    this.rings.push({ m, t: 0, size });
  }

  /** 落地 / 跳跃时脚下扬起的灰尘 */
  dust(pos, count = 8) {
    this.burst(pos.clone().setY(pos.y + 0.1), 0xf0dcc0, count, 0.14, 3, 1);
  }

  number(pos, text, cls = '') {
    const el = document.createElement('div');
    el.className = 'floater ' + cls;
    el.textContent = text;
    this.layer.appendChild(el);
    this.nums.push({ el, pos: pos.clone(), t: 0 });
  }

  update(dt) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt * 2.5;
      r.m.scale.setScalar(0.3 + r.t * r.size);
      r.m.material.opacity = Math.max(0, 0.9 * (1 - r.t));
      if (r.t >= 1) { this.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); this.rings.splice(i, 1); }
    }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      p.v.y -= p.g * dt;
      if (p.g < 5) p.v.multiplyScalar(1 - 2 * dt);
      p.m.position.addScaledVector(p.v, dt);
      p.m.scale.setScalar(Math.max(0.001, p.s0 * Math.min(1, p.life * 2)));
      if (p.life <= 0) {
        this.scene.remove(p.m);
        p.m.material.dispose();
        this.parts.splice(i, 1);
      }
    }
    const v = new THREE.Vector3();
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const n = this.nums[i];
      n.t += dt;
      v.copy(n.pos);
      v.y += n.t * 1.5;
      v.project(this.camera);
      const x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight;
      n.el.style.transform = `translate(${x}px, ${y}px) translate(-50%,-50%) scale(${1 + Math.max(0, 0.3 - n.t)})`;
      n.el.style.opacity = String(Math.max(0, 1 - n.t / 0.9));
      if (n.t > 0.9 || v.z > 1) {
        n.el.remove();
        this.nums.splice(i, 1);
      }
    }
  }
}
