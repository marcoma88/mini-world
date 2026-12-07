import * as THREE from 'three';

// 三段色阶的卡通光影
const gradientMap = (() => {
  const tex = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
})();

export function toon(color, extra = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap, ...extra });
}

const outlineMat = new THREE.MeshBasicMaterial({ color: 0x3a2414, side: THREE.BackSide });

/** 反向外壳描边：在物件外面套一个稍大的、只画背面的深色外壳 */
export function outline(mesh, t = 0.035) {
  const g = mesh.geometry;
  g.computeBoundingBox();
  const s = new THREE.Vector3();
  g.boundingBox.getSize(s);
  const o = new THREE.Mesh(g, outlineMat);
  o.scale.set(
    s.x > 1e-4 ? 1 + (2 * t) / s.x : 1,
    s.y > 1e-4 ? 1 + (2 * t) / s.y : 1,
    s.z > 1e-4 ? 1 + (2 * t) / s.z : 1,
  );
  o.raycast = () => {};
  mesh.add(o);
  return mesh;
}

// 描边：顺着法线往外推一点的反向外壳（骨架模型、Blender 道具都能用；每种粗细一个材质）
const skinOutlineMats = new Map();
export function addSkinnedOutline(mesh, t = 0.022) {
  let mat = skinOutlineMats.get(t);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color: 0x3a2414, side: THREE.BackSide });
    // 在「相机空间」往外推：粗细就是真实的世界单位，不受模型压缩（量化缩放）影响
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
	#ifdef USE_SKINNING
		vec3 olN = objectNormal;
	#else
		vec3 olN = normal;
	#endif
	mvPosition.xyz += normalize(normalMatrix * olN) * ${t.toFixed(4)};
	gl_Position = projectionMatrix * mvPosition;`);
    };
    mat.customProgramCacheKey = () => `skin-outline-${t}`;
    skinOutlineMats.set(t, mat);
  }
  const o = mesh.isSkinnedMesh ? new THREE.SkinnedMesh(mesh.geometry, mat) : new THREE.Mesh(mesh.geometry, mat);
  o.position.copy(mesh.position);
  o.quaternion.copy(mesh.quaternion);
  o.scale.copy(mesh.scale);
  if (mesh.isSkinnedMesh) o.bind(mesh.skeleton, mesh.bindMatrix);
  o.frustumCulled = false;
  o.raycast = () => {};
  mesh.parent.add(o);
  return o;
}

/** 快捷建一个带描边、有阴影的卡通零件 */
export function part(geo, color, { t = 0.035, noOutline = false, extra } = {}) {
  const m = new THREE.Mesh(geo, toon(color, extra));
  m.castShadow = true;
  m.receiveShadow = true;
  if (!noOutline) outline(m, t);
  return m;
}

/** 用 canvas 画图做贴图 */
export function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  return tex;
}
