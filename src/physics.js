// 简单的碰撞系统：所有关卡物件都是「方盒」或「竖直圆柱」碰撞体。
// 角色是一个竖直圆柱（脚底位置 pos，半径 r，高度 h）。

export const GRAVITY = 26;
const STEP = 0.35; // 可以直接走上去的台阶高度

export const colliders = [];

export function clearColliders() {
  colliders.length = 0;
}

export function addBox(cx, cy, cz, sx, sy, sz) {
  const c = {
    type: 'box',
    minX: cx - sx / 2, maxX: cx + sx / 2,
    minY: cy - sy / 2, maxY: cy + sy / 2,
    minZ: cz - sz / 2, maxZ: cz + sz / 2,
  };
  colliders.push(c);
  return c;
}

export function addCyl(x, z, r, minY, maxY) {
  const c = { type: 'cyl', x, z, r, minY, maxY };
  colliders.push(c);
  return c;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function overlapsXZ(c, x, z, r) {
  if (c.type === 'box') {
    const dx = x - clamp(x, c.minX, c.maxX);
    const dz = z - clamp(z, c.minZ, c.maxZ);
    return dx * dx + dz * dz < r * r;
  }
  const dx = x - c.x, dz = z - c.z, rr = r + c.r;
  return dx * dx + dz * dz < rr * rr;
}

/** 在 (x,z) 处、不高于 maxY 的最高地面高度；没有地面返回 -Infinity */
export function groundHeightAt(x, z, r, maxY) {
  let h = -Infinity;
  for (const c of colliders) {
    if (c.maxY <= maxY + 1e-4 && c.maxY > h && overlapsXZ(c, x, z, r)) h = c.maxY;
  }
  return h;
}

/** 站在高度 y 的物体在 (x,z) 会不会撞墙 */
export function blockedAt(x, z, r, y, h = 0.8) {
  for (const c of colliders) {
    if (c.maxY > y + STEP && c.minY < y + h && overlapsXZ(c, x, z, r)) return true;
  }
  return false;
}

/** 点是否在某个碰撞体内部（用于弹丸） */
export function pointInside(x, y, z) {
  for (const c of colliders) {
    if (y < c.minY || y > c.maxY) continue;
    if (c.type === 'box') {
      if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ) return true;
    } else {
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < c.r * c.r) return true;
    }
  }
  return false;
}

function pushOut(c, p, r) {
  if (c.type === 'box') {
    const dx = p.x - clamp(p.x, c.minX, c.maxX);
    const dz = p.z - clamp(p.z, c.minZ, c.maxZ);
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) return;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      p.x += (dx / d) * (r - d);
      p.z += (dz / d) * (r - d);
    } else {
      const l = p.x - c.minX, rt = c.maxX - p.x, b = p.z - c.minZ, f = c.maxZ - p.z;
      const m = Math.min(l, rt, b, f);
      if (m === l) p.x = c.minX - r;
      else if (m === rt) p.x = c.maxX + r;
      else if (m === b) p.z = c.minZ - r;
      else p.z = c.maxZ + r;
    }
  } else {
    let dx = p.x - c.x, dz = p.z - c.z;
    const rr = r + c.r;
    let d = Math.hypot(dx, dz);
    if (d >= rr) return;
    if (d < 1e-6) { dx = 1; dz = 0; d = 1; }
    p.x = c.x + (dx / d) * rr;
    p.z = c.z + (dz / d) * rr;
  }
}

/** 移动一个角色身体 { pos, vel, r, h, grounded } */
export function moveBody(b, dt) {
  const prevY = b.pos.y;
  b.vel.y = Math.max(b.vel.y - GRAVITY * dt, -30);
  b.pos.y += b.vel.y * dt;
  b.grounded = false;

  for (const c of colliders) {
    if (!overlapsXZ(c, b.pos.x, b.pos.z, b.r * 0.8)) continue;
    if (b.pos.y < c.maxY && b.pos.y + b.h > c.minY) {
      if (b.vel.y <= 0 && prevY >= c.maxY - STEP) {
        b.pos.y = c.maxY;
        b.vel.y = 0;
        b.grounded = true;
      } else if (b.vel.y > 0 && prevY + b.h <= c.minY + 0.05) {
        b.pos.y = c.minY - b.h;
        b.vel.y = 0;
      }
    }
  }

  b.pos.x += b.vel.x * dt;
  b.pos.z += b.vel.z * dt;
  for (const c of colliders) {
    if (b.pos.y >= c.maxY - STEP || b.pos.y + b.h <= c.minY) continue;
    pushOut(c, b.pos, b.r);
  }
}
