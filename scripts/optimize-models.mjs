// 压缩 Blender 导出的模型：art/models/*.glb → public/models/*.glb
// 用法：npm run models
//
// 做了什么：
//  1. dedup / prune：去掉重复和没用到的资料（材质除外）
//  2. weld：完全相同的点合并
//  3. resample：动画里多余的关键帧去掉（看起来一样）
//  4. meshopt：顶点重新排序 + 量化（位置/法线/颜色用较小的整数存）+ meshopt 压缩
//     游戏里用 three.js 的 MeshoptDecoder 解压（很快，不用额外下载）
import { readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, resample, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'art', 'models');
const OUT = join(ROOT, 'public', 'models');
mkdirSync(OUT, { recursive: true });

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
let before = 0, after = 0;
for (const f of readdirSync(SRC).filter((f) => f.endsWith('.glb'))) {
  const src = join(SRC, f), dst = join(OUT, f);
  const doc = await io.read(src);
  // 材质不合并：游戏靠材质名字（Face/Skin/Glow）认零件，白色的 Face 和 Body 不能被当成一样
  await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld(), resample(),
    // 留着 UV：脸的照片是游戏里才贴上去的，模型本身没有贴图，不能把 UV 当成没用的删掉
    prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(dst, doc);
  const a = statSync(src).size, b = statSync(dst).size;
  before += a;
  after += b;
  console.log(`${f.padEnd(16)} ${kb(a).padStart(8)} → ${kb(b).padStart(7)}  (${Math.round((b / a) * 100)}%)`);
}
console.log(`${'合计'.padEnd(14)} ${kb(before).padStart(8)} → ${kb(after).padStart(7)}  (${Math.round((after / before) * 100)}%)`);
