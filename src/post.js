import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// 后期处理：
// 1. 移轴模糊（画面上下变模糊）→ 像微距镜头拍小东西，"小人在大世界"的感觉
// 2. 泛光（发光的道具、屏幕、灯泡会晕开）
// 3. 暗角 + 稍微提高饱和度，画面更温暖、更像动画电影

const MiniatureShader = {
  uniforms: {
    tDiffuse: { value: null },
    resolution: { value: new THREE.Vector2(1, 1) },
    focusY: { value: 0.45 },
    blur: { value: 3.0 },
    saturation: { value: 1.12 },
    vignette: { value: 0.35 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 resolution;
    uniform float focusY, blur, saturation, vignette;
    varying vec2 vUv;
    void main() {
      float d = abs(vUv.y - focusY);
      float amt = smoothstep(0.16, 0.55, d) * blur;
      vec2 px = amt / resolution;
      vec4 c = texture2D(tDiffuse, vUv) * 0.2;
      c += texture2D(tDiffuse, vUv + px * vec2( 1.0,  0.3)) * 0.1;
      c += texture2D(tDiffuse, vUv + px * vec2(-1.0, -0.3)) * 0.1;
      c += texture2D(tDiffuse, vUv + px * vec2( 0.3, -1.0)) * 0.1;
      c += texture2D(tDiffuse, vUv + px * vec2(-0.3,  1.0)) * 0.1;
      c += texture2D(tDiffuse, vUv + px * vec2( 1.6,  1.4)) * 0.1;
      c += texture2D(tDiffuse, vUv + px * vec2(-1.6, -1.4)) * 0.1;
      c += texture2D(tDiffuse, vUv + px * vec2( 1.4, -1.6)) * 0.1;
      c += texture2D(tDiffuse, vUv + px * vec2(-1.4,  1.6)) * 0.1;
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, saturation);
      vec2 v = vUv - 0.5;
      c.rgb *= 1.0 - dot(v, v) * vignette * 2.0;
      gl_FragColor = c;
    }`,
};

export function createPost(renderer, scene, camera) {
  // 手机用低画质（不开泛光），保持流畅
  const low = matchMedia('(pointer: coarse)').matches;
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(Math.min(devicePixelRatio, low ? 1.5 : 2));
  composer.addPass(new RenderPass(scene, camera));
  let bloom = null;
  if (!low) {
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.45, 0.5, 1.05);
    composer.addPass(bloom);
  }
  const mini = new ShaderPass(MiniatureShader);
  composer.addPass(mini);
  composer.addPass(new OutputPass());

  const setSize = (w, h) => {
    composer.setSize(w, h);
    mini.uniforms.resolution.value.set(w, h);
  };
  setSize(innerWidth, innerHeight);

  return {
    low,
    composer,
    mini,
    setSize,
    render: () => composer.render(),
  };
}

/** 空气中飘浮的小灰尘，在灯光下闪闪发亮 */
export class Motes {
  constructor(scene, count = 220) {
    const pos = new Float32Array(count * 3);
    this.seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 70;
      pos[i * 3 + 1] = Math.random() * 14;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 44;
      this.seed[i] = Math.random() * 100;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dot = document.createElement('canvas');
    dot.width = dot.height = 32;
    const c = dot.getContext('2d');
    const grad = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,250,230,1)');
    grad.addColorStop(1, 'rgba(255,250,230,0)');
    c.fillStyle = grad;
    c.fillRect(0, 0, 32, 32);
    const mat = new THREE.PointsMaterial({
      size: 0.18, map: new THREE.CanvasTexture(dot), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0.7,
    });
    this.points = new THREE.Points(g, mat);
    scene.add(this.points);
    this.t = 0;
  }

  update(dt) {
    this.t += dt;
    const p = this.points.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = this.seed[i];
      let y = p.getY(i) + dt * 0.15;
      if (y > 14) y = 0;
      p.setXYZ(i, p.getX(i) + Math.sin(this.t * 0.3 + s) * dt * 0.2, y, p.getZ(i) + Math.cos(this.t * 0.25 + s) * dt * 0.2);
    }
    p.needsUpdate = true;
  }
}
