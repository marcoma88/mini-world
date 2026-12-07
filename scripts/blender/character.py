"""
迷你世界 · 主角小人（Blender 脚本自动生成）

用法（不用打开 Blender 界面）：
  blender --background --factory-startup --python scripts/blender/character.py

输出：
  art/models/player.glb       原始模型（骨架 + 6 个动画），再用 npm run models 压缩到 public/models
  art/previews/player.png     预览图

设计要点：
- 大头玩偶比例，跟游戏原本的小人一样大小（约 1.8 高），碰撞不用改。
- 只用 3 种材质：Body（顶点颜色上色）、Skin（游戏里跟照片肤色）、Face（游戏里贴真人脸）
  → 游戏里只要 3 次绘制，比原本 20 多个零件少很多。
- 每个零件整块绑在一根骨头上（玩偶关节的感觉，也最省效能）。
- 动画：idle 待机、run 跑步、jump 跳跃、attack 挥打、shoot 弹弓、celebrate 庆祝。
- 坐标：Blender 里面向 -Y、Z 朝上；导出 glTF 后变成面向 +Z、Y 朝上（正好对上游戏）。
"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector, Euler, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT_GLB = os.path.join(ROOT, 'art', 'models', 'player.glb')  # 原始模型；npm run models 压缩后放到 public/models
PREV_DIR = os.path.join(ROOT, 'art', 'previews')
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(PREV_DIR, exist_ok=True)

# ---------------- 清空场景 ----------------
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.armatures, bpy.data.actions, bpy.data.images):
    for d in list(coll):
        coll.remove(d)
scene = bpy.context.scene
scene.render.fps = 30

# ---------------- 颜色 ----------------
def srgb(h):
    return tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))

def lin(h):
    return tuple((c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb(h))

C = dict(
    shirt='#ff8a3d', pants='#3d6fd9', pants_dk='#2f58b8', shoe='#e8553f', sole='#f4f1ea',
    hair='#4a2c1a', hair_hi='#6b4128', bag='#59c26a', bag_dk='#3f9e52', button='#ffd23f',
)
SKIN = '#ffd9b8'

# ---------------- 材质（导出用 Principled，游戏里会换成卡通材质） ----------------
def principled(name, color=(1, 1, 1), use_vcol=False):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = 0.8
    if use_vcol:
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Col'
        nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    return m

MATS = {
    'Body': principled('Body', use_vcol=True),
    'Skin': principled('Skin', lin(SKIN)),
    'Face': principled('Face', (1, 1, 1)),
}
MAT_INDEX = {'Body': 0, 'Skin': 1, 'Face': 2}

# ---------------- 建模小工具 ----------------
parts = []

def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob

def finish(ob, bone, color=None, mat='Body'):
    me = ob.data
    for m in ('Body', 'Skin', 'Face'):
        me.materials.append(MATS[m])
    for p in me.polygons:
        p.material_index = MAT_INDEX[mat]
        p.use_smooth = True
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    c = lin(color) if color else (1.0, 1.0, 1.0)
    for d in attr.data:
        d.color = (*c, 1.0)
    vg = ob.vertex_groups.new(name=bone)
    vg.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
    parts.append(ob)
    return ob

def xform(bm, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), basis=None):
    R = basis.to_4x4() if basis is not None else Euler(rot).to_matrix().to_4x4()
    M = Matrix.Translation(Vector(loc)) @ R @ Matrix.Diagonal((*scale, 1))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)

def sphere(name, r, loc, scale=(1, 1, 1), rot=(0, 0, 0), seg=24, rings=15, stretch=0.0,
           bone='spine', color=None, mat='Body', basis=None, cut_below=None):
    """球（rings 用单数，赤道没有一圈点，拉长时就变成胶囊）"""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    if cut_below is not None:
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < cut_below], context='VERTS')
    if stretch:
        for v in bm.verts:
            if v.co.z > 1e-6:
                v.co.z += stretch / 2
            elif v.co.z < -1e-6:
                v.co.z -= stretch / 2
    xform(bm, loc, rot, scale, basis)
    return finish(mesh_obj(name, bm), bone, color, mat)

def capsule(name, r, a, b, seg=12, rings=9, **kw):
    a, b = Vector(a), Vector(b)
    d = b - a
    basis = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix()
    return sphere(name, r, (a + b) / 2, stretch=d.length, basis=basis, seg=seg, rings=rings, **kw)

def rbox(name, size, loc, rot=(0, 0, 0), bevel=0.04, segs=3, bone='spine', color=None, mat='Body'):
    """圆角盒子"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segs, affect='EDGES', profile=0.5)
    xform(bm, loc, rot)
    return finish(mesh_obj(name, bm), bone, color, mat)

def cylinder(name, r, depth, loc, rot=(0, 0, 0), seg=16, bone='spine', color=None, mat='Body'):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r, depth=depth)
    xform(bm, loc, rot)
    return finish(mesh_obj(name, bm), bone, color, mat)

# ---------------- 头 ----------------
HEAD_C = Vector((0, 0, 1.32))
HEAD_R = 0.44
sphere('skull', HEAD_R, HEAD_C, seg=28, rings=17, bone='head', mat='Skin')

def face_patch(r):
    """脸：头前面的一块球面，UV 跟游戏原本的脸完全一样，照片脸直接贴得上"""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    NA, NP = 18, 12
    A0, A1 = -0.75, 0.75                         # 左右角度
    P0, P1 = math.pi / 2 - 0.72, math.pi / 2 + 0.68  # 从头顶量起的角度
    grid, uv = [], {}
    for j in range(NP + 1):
        pol = P0 + (P1 - P0) * j / NP
        row = []
        for i in range(NA + 1):
            az = A0 + (A1 - A0) * i / NA
            p = HEAD_C + Vector((r * math.sin(pol) * math.sin(az), -r * math.sin(pol) * math.cos(az), r * math.cos(pol)))
            v = bm.verts.new(p)
            uv[v] = (i / NA, 1 - j / NP)
            row.append(v)
        grid.append(row)
    for j in range(NP):
        for i in range(NA):
            f = bm.faces.new((grid[j][i], grid[j + 1][i], grid[j + 1][i + 1], grid[j][i + 1]))
            f.normal_update()
            if f.normal.dot(f.calc_center_median() - HEAD_C) < 0:
                f.normal_flip()
            for l in f.loops:
                l[uvl].uv = uv[l.vert]
    return finish(mesh_obj('face', bm), 'head', mat='Face')

face_patch(HEAD_R + 0.006)

# 耳朵
for s in (-1, 1):
    sphere(f'ear{s}', 0.085, (s * 0.435, 0.03, 1.3), scale=(0.55, 0.8, 1), seg=16, rings=11, bone='head', mat='Skin')

# 头发：后脑勺的发帽 + 前面一撮撮的刘海 + 两边鬓角 + 头顶翘毛
def head_point(pol, az, rr):
    n = Vector((math.sin(pol) * math.sin(az), -math.sin(pol) * math.cos(az), math.cos(pol)))
    t = Vector((math.cos(pol) * math.sin(az), -math.cos(pol) * math.cos(az), -math.sin(pol)))
    return HEAD_C + n * rr, n, t

sphere('hair_cap', 0.468, HEAD_C, rot=(-0.38, 0, 0), seg=28, rings=17, bone='head', color=C['hair'],
       cut_below=0.468 * math.cos(math.pi * 0.42))

def lock(name, pol, az, size, color=C['hair'], push=0.02):
    p, n, t = head_point(pol, az, HEAD_R + push)
    b = t.cross(n).normalized()
    basis = Matrix((b, n, t)).transposed()  # 局部 x→b, y→n(朝外), z→t(顺着头往下)
    sphere(name, 1.0, p + t * size[2] * 0.45, scale=size, basis=basis, seg=12, rings=9, bone='head', color=color)

for k, az in enumerate((-0.62, -0.3, 0.02, 0.34, 0.64)):
    lock(f'fringe{k}', 0.86 + abs(az) * 0.12, az, (0.11, 0.05, 0.13 + (0.03 if k % 2 else 0)))
for s in (-1, 1):
    lock(f'side{s}', 1.15, s * 1.32, (0.09, 0.05, 0.2))
# 头顶翘毛（两个弯弯的小水滴）
sphere('cowlick1', 1.0, HEAD_C + Vector((0.04, 0.05, 0.5)), scale=(0.05, 0.05, 0.12), rot=(0.2, -0.5, 0), seg=12, rings=9, bone='head', color=C['hair'])
sphere('cowlick2', 1.0, HEAD_C + Vector((0.12, 0.06, 0.56)), scale=(0.035, 0.035, 0.08), rot=(0.1, 0.9, 0), seg=12, rings=9, bone='head', color=C['hair_hi'])

# ---------------- 身体 ----------------
cylinder('neck', 0.1, 0.14, (0, 0, 0.98), bone='spine', mat='Skin')
sphere('torso', 1.0, (0, 0, 0.76), scale=(0.27, 0.23, 0.27), seg=24, rings=15, bone='spine', color=C['shirt'])
# 吊带裤：下半身 + 胸前的布 + 口袋 + 扣子
sphere('pants', 1.0, (0, 0, 0.56), scale=(0.29, 0.25, 0.2), seg=24, rings=15, bone='hips', color=C['pants'])
rbox('bib', (0.3, 0.06, 0.24), (0, -0.2, 0.74), rot=(-0.12, 0, 0), bevel=0.025, bone='spine', color=C['pants'])
rbox('pocket', (0.13, 0.03, 0.09), (0, -0.235, 0.71), rot=(-0.12, 0, 0), bevel=0.012, bone='spine', color=C['pants_dk'])
for s in (-1, 1):
    sphere(f'button{s}', 0.03, (s * 0.1, -0.235, 0.84), scale=(1, 0.6, 1), seg=12, rings=9, bone='spine', color=C['button'])
    capsule(f'strap{s}', 0.025, (s * 0.1, -0.2, 0.86), (s * 0.11, -0.08, 1.0), bone='spine', color=C['pants'])
# 背包：主体 + 盖子 + 外口袋 + 背带
rbox('bag', (0.36, 0.18, 0.4), (0, 0.3, 0.78), bevel=0.07, segs=3, bone='spine', color=C['bag'])
rbox('bag_flap', (0.38, 0.21, 0.13), (0, 0.31, 0.95), bevel=0.05, segs=3, bone='spine', color=C['bag_dk'])
rbox('bag_pocket', (0.24, 0.07, 0.15), (0, 0.405, 0.68), bevel=0.03, segs=3, bone='spine', color=C['bag_dk'])
sphere('bag_clasp', 0.03, (0, 0.425, 0.9), scale=(1, 0.6, 1), seg=12, rings=9, bone='spine', color=C['button'])
for s in (-1, 1):
    capsule(f'bstrap_top{s}', 0.03, (s * 0.19, 0.22, 0.93), (s * 0.2, -0.06, 0.99), bone='spine', color=C['bag_dk'])
    capsule(f'bstrap_front{s}', 0.03, (s * 0.2, -0.06, 0.99), (s * 0.22, -0.17, 0.78), bone='spine', color=C['bag_dk'])

# ---------------- 手臂 ----------------
for s, side in ((1, 'L'), (-1, 'R')):
    sphere(f'sleeve{side}', 0.12, (s * 0.33, 0, 0.88), scale=(1, 1, 1.05), seg=16, rings=11, bone=f'arm_{side}', color=C['shirt'])
    capsule(f'forearm{side}', 0.075, (s * 0.34, 0, 0.82), (s * 0.34, 0, 0.62), bone=f'arm_{side}', mat='Skin')
    sphere(f'hand{side}', 0.1, (s * 0.34, 0, 0.54), scale=(0.95, 0.88, 1.05), seg=16, rings=11, bone=f'hand_{side}', mat='Skin')
    sphere(f'thumb{side}', 0.045, (s * 0.3, -0.075, 0.57), scale=(1, 1, 1.2), seg=12, rings=9, bone=f'hand_{side}', mat='Skin')

# ---------------- 腿和鞋 ----------------
for s, side in ((1, 'L'), (-1, 'R')):
    capsule(f'leg{side}', 0.1, (s * 0.13, 0, 0.44), (s * 0.13, 0, 0.17), bone=f'leg_{side}', color=C['pants'])
    cylinder(f'cuff{side}', 0.112, 0.06, (s * 0.13, 0, 0.19), bone=f'leg_{side}', color=C['pants_dk'])
    sphere(f'shoe{side}', 0.13, (s * 0.13, -0.05, 0.085), scale=(0.95, 1.4, 0.6), seg=18, rings=11, bone=f'foot_{side}', color=C['shoe'])
    sphere(f'sole{side}', 0.13, (s * 0.13, -0.05, 0.035), scale=(1.02, 1.47, 0.28), seg=18, rings=7, bone=f'foot_{side}', color=C['sole'])
    sphere(f'toe{side}', 0.07, (s * 0.13, -0.19, 0.065), scale=(1.25, 0.85, 0.7), seg=16, rings=11, bone=f'foot_{side}', color=C['sole'])

# ---------------- 合并成一个网格 ----------------
with bpy.context.temp_override(active_object=parts[0], selected_editable_objects=parts, selected_objects=parts):
    bpy.ops.object.join()
doll = parts[0]
doll.name = doll.data.name = 'Doll'
doll.data.color_attributes.active_color = doll.data.color_attributes['Col']
uvl = doll.data.uv_layers['UVMap']
doll.data.uv_layers.active = uvl
uvl.active_render = True

# ---------------- 骨架 ----------------
arm_data = bpy.data.armatures.new('Rig')
rig = bpy.data.objects.new('Rig', arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
BONES = [
    ('root', None, (0, 0, 0), (0, 0, 0.25)),
    ('hips', 'root', (0, 0, 0.42), (0, 0, 0.62)),
    ('spine', 'hips', (0, 0, 0.62), (0, 0, 0.98)),
    ('head', 'spine', (0, 0, 0.98), (0, 0, 1.75)),
    ('arm_L', 'spine', (0.34, 0, 0.9), (0.34, 0, 0.6)),
    ('hand_L', 'arm_L', (0.34, 0, 0.6), (0.34, 0, 0.45)),
    ('arm_R', 'spine', (-0.34, 0, 0.9), (-0.34, 0, 0.6)),
    ('hand_R', 'arm_R', (-0.34, 0, 0.6), (-0.34, 0, 0.45)),
    ('leg_L', 'hips', (0.13, 0, 0.47), (0.13, 0, 0.12)),
    ('foot_L', 'leg_L', (0.13, 0, 0.12), (0.13, -0.15, 0.05)),
    ('leg_R', 'hips', (-0.13, 0, 0.47), (-0.13, 0, 0.12)),
    ('foot_R', 'leg_R', (-0.13, 0, 0.12), (-0.13, -0.15, 0.05)),
]
for name, parent, h, t in BONES:
    eb = arm_data.edit_bones.new(name)
    eb.head, eb.tail = Vector(h), Vector(t)
    eb.roll = 0
    if parent:
        eb.parent = arm_data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

doll.parent = rig
mod = doll.modifiers.new('Armature', 'ARMATURE')
mod.object = rig

# ---------------- 动画 ----------------
# 每个姿势用「身体方向」的角度来写：X 轴 = 左右轴（手脚往前摆是负数、身体前倾是正数），
# Y 轴 = 前后轴（左手往外张是负数、右手往外张是正数），Z 轴 = 上下轴（转身）。
REST = {b.name: b.matrix_local.to_quaternion() for b in arm_data.bones}
rig.animation_data_create()

def abd(a):
    """两只手同时往外张开 a 弧度"""
    return {'L': (0, -a, 0), 'R': (0, a, 0)}

def key(frame, pose, rootz=0.0):
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        q = Euler(pose.get(pb.name, (0, 0, 0)), 'YXZ').to_quaternion()  # 先张开(Y)再前后摆(X)，手举高时才不会往内收
        R = REST[pb.name]
        pb.rotation_quaternion = R.inverted() @ q @ R
        pb.keyframe_insert('rotation_quaternion', frame=frame)
    rb = rig.pose.bones['root']
    rb.location = REST['root'].inverted() @ Vector((0, 0, rootz))
    rb.keyframe_insert('location', frame=frame)

def arms(lx, la, rx, ra, lz=0.0, rz=0.0):
    return {'arm_L': (lx, -la, lz), 'arm_R': (rx, ra, rz)}

def action(name, frames):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data.action = act
    for f, pose, rz in frames:
        key(f, pose, rz)
    return act

# 待机：呼吸、头轻轻歪、手微微摆（2 秒循环）
idle0 = {'spine': (0.03, 0, 0), 'head': (0.0, 0, 0), **arms(0.05, 0.1, 0.05, 0.1)}
idle1 = {'spine': (-0.01, 0, 0), 'head': (0.06, 0.07, 0), **arms(0.0, 0.15, 0.0, 0.15)}
action('idle', [(0, idle0, 0.0), (30, idle1, -0.012), (60, idle0, 0.0)])

# 跑步：手脚交替、身体前倾、上下弹（0.6 秒一步循环）
def run_pose(s):
    return {
        'spine': (0.2, 0, 0.12 * s), 'head': (-0.1, 0, -0.08 * s), 'hips': (0, 0, -0.1 * s),
        'leg_L': (-0.85 * s, 0, 0), 'leg_R': (0.85 * s, 0, 0),
        'foot_L': (-0.3 * s if s > 0 else 0.5, 0, 0), 'foot_R': (0.5 if s > 0 else 0.3, 0, 0),
        **arms(0.8 * s, 0.15, -0.8 * s, 0.15),
    }
def run_pass():
    return {'spine': (0.2, 0, 0), 'head': (-0.1, 0, 0), **arms(0, 0.15, 0, 0.15)}
action('run', [(0, run_pose(1), 0.0), (4.5, run_pass(), 0.07), (9, run_pose(-1), 0.0), (13.5, run_pass(), 0.07), (18, run_pose(1), 0.0)])

# 跳跃：空中姿势（一手举高、一腿抬起）
jump0 = {'spine': (-0.08, 0, 0), 'head': (-0.15, 0, 0), 'leg_L': (-0.65, 0, 0), 'foot_L': (-0.2, 0, 0),
         'leg_R': (0.35, 0, 0), 'foot_R': (0.45, 0, 0), **arms(-2.3, 0.7, -0.4, 0.6)}
jump1 = dict(jump0, **{'leg_L': (-0.75, 0, 0), 'leg_R': (0.42, 0, 0), **arms(-2.45, 0.8, -0.5, 0.65)})
action('jump', [(0, jump0, 0.0), (8, jump1, 0.0), (16, jump0, 0.0)])

# 挥打（0.4 秒）：举高蓄力 → 快速往前劈 → 收势；第 5 帧左右打中（游戏在 40% 时判定）
def atk(rx, sp, sz, lx, hd, ra=0.12):
    return {'spine': (sp, 0, sz), 'head': (hd, 0, -sz * 0.5), **arms(lx, 0.3, rx, ra)}
action('attack', [
    (0, atk(-2.7, -0.14, 0.3, 0.35, 0.08, 0.75), 0.0),
    (2, atk(-2.85, -0.18, 0.34, 0.4, 0.1, 0.8), 0.0),
    (5, atk(-0.7, 0.28, -0.22, 0.45, -0.1, 0.3), -0.02),
    (8, atk(-0.15, 0.22, -0.28, 0.3, -0.06), -0.01),
    (12, atk(-0.4, 0.05, -0.05, 0.1, 0.0), 0.0),
])

# 弹弓：双手往前伸、拉、放
def sht(rx, lx, sz):
    return {'spine': (0.05, 0, sz), 'head': (0.05, 0, -sz), **arms(lx, -0.25, rx, -0.1)}
action('shoot', [(0, sht(-1.45, -1.5, -0.1), 0.0), (3, sht(-1.3, -1.55, -0.16), 0.0),
                 (5, sht(-1.85, -1.6, -0.06), 0.0), (12, sht(-1.5, -1.5, -0.1), 0.0)])

# 庆祝：双手举高挥舞、原地跳
def cel(wave, tuck, hd):
    return {'spine': (-0.12, 0, 0), 'head': (hd, 0, 0), 'leg_L': (-tuck, 0, 0), 'leg_R': (-tuck * 0.6, 0, 0),
            'foot_L': (tuck * 0.8, 0, 0), 'foot_R': (tuck * 0.8, 0, 0), **arms(-0.3, 2.3 + wave, -0.3, 2.3 - wave)}
action('celebrate', [(0, cel(0.0, 0.0, -0.15), 0.0), (6, cel(0.3, 0.35, -0.25), 0.35), (12, cel(0.0, 0.0, -0.15), 0.0),
                     (18, cel(-0.3, 0.35, -0.25), 0.35), (24, cel(0.0, 0.0, -0.15), 0.0)])

rig.animation_data.action = bpy.data.actions['idle']
scene.frame_set(0)

# ---------------- 统计 ----------------
tris = sum(len(p.vertices) - 2 for p in doll.data.polygons)
print(f'[character] verts={len(doll.data.vertices)} tris={tris} bones={len(arm_data.bones)} actions={[a.name for a in bpy.data.actions]}')

# ---------------- 导出 glb ----------------
bpy.ops.object.select_all(action='DESELECT')
doll.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
opts = dict(filepath=OUT_GLB, export_format='GLB', use_selection=True, export_apply=False,
            export_animations=True, export_animation_mode='ACTIONS', export_skins=True, export_yup=True,
            export_vertex_color='MATERIAL', export_cameras=False, export_lights=False)
try:
    bpy.ops.export_scene.gltf(**opts)
except TypeError as e:
    print('[character] export option fallback:', e)
    for k in ('export_vertex_color', 'export_cameras', 'export_lights'):
        opts.pop(k, None)
    bpy.ops.export_scene.gltf(**opts)
print(f'[character] exported {OUT_GLB} ({os.path.getsize(OUT_GLB) // 1024} KB)')

if '--no-preview' in sys.argv:
    sys.exit(0)

# =====================================================================
#  以下只是为了渲染预览图（不会影响游戏模型）
# =====================================================================
def default_face_image(size=256):
    """跟游戏里一样的默认卡通脸"""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    yy = (size - 1) - yy  # Blender 的图片从下往上
    img = np.zeros((size, size, 4), np.float32)
    img[..., :3] = srgb(SKIN)
    img[..., 3] = 1
    def ell(cx, cy, rx, ry):
        return ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1
    cheek = srgb('#ff7878')
    for cx in (52, 204):
        m = ell(cx, 165, 22, 12)
        img[m, :3] = img[m, :3] * 0.5 + np.array(cheek) * 0.5
    for cx in (80, 176):
        img[ell(cx, 120, 16, 24), :3] = srgb('#2b1a10')
    for cx in (86, 182):
        img[ell(cx, 110, 6, 6), :3] = 1
    d = np.hypot(xx - 128, yy - 160)
    ang = np.arctan2(yy - 160, xx - 128)
    img[(np.abs(d - 28) < 4) & (ang > 0.2) & (ang < math.pi - 0.2), :3] = srgb('#2b1a10')
    im = bpy.data.images.new('face_gen', size, size, alpha=True)
    im.pixels.foreach_set(img.ravel())
    path = os.path.join(PREV_DIR, '_face.png')
    im.filepath_raw = path
    im.file_format = 'PNG'
    im.save()
    return bpy.data.images.load(path)

def toon_material(m, color_node_fn):
    """卡通三段光影（跟游戏里的 3 段色阶一样）"""
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    diff = nt.nodes.new('ShaderNodeBsdfDiffuse')
    s2r = nt.nodes.new('ShaderNodeShaderToRGB')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.0, (0.45, 0.45, 0.5, 1)
    els[1].position, els[1].color = 0.2, (0.75, 0.74, 0.76, 1)
    e3 = els.new(0.55)
    e3.color = (1, 1, 1, 1)
    mul = nt.nodes.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    emi = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(diff.outputs[0], s2r.inputs[0])
    nt.links.new(s2r.outputs['Color'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], mul.inputs[6])
    nt.links.new(color_node_fn(nt), mul.inputs[7])
    nt.links.new(mul.outputs[2], emi.inputs['Color'])
    nt.links.new(emi.outputs[0], out.inputs['Surface'])

def vcol(nt):
    n = nt.nodes.new('ShaderNodeVertexColor')
    n.layer_name = 'Col'
    return n.outputs['Color']

def flat(c):
    def f(nt):
        n = nt.nodes.new('ShaderNodeRGB')
        n.outputs[0].default_value = (*c, 1)
        return n.outputs[0]
    return f

face_img = default_face_image()
def facetex(nt):
    n = nt.nodes.new('ShaderNodeTexImage')
    n.image = face_img
    return n.outputs['Color']

toon_material(MATS['Body'], vcol)
toon_material(MATS['Skin'], flat(lin(SKIN)))
toon_material(MATS['Face'], facetex)

# 描边：反向外壳（游戏里用的同一招）
ol = bpy.data.materials.new('Outline')
try:
    ol.use_nodes = True
except Exception:
    pass
ol.use_backface_culling = True
ol.node_tree.nodes.clear()
o_out = ol.node_tree.nodes.new('ShaderNodeOutputMaterial')
o_emi = ol.node_tree.nodes.new('ShaderNodeEmission')
o_emi.inputs['Color'].default_value = (*lin('#3a2414'), 1)
ol.node_tree.links.new(o_emi.outputs[0], o_out.inputs['Surface'])
doll.data.materials.append(ol)
sol = doll.modifiers.new('Outline', 'SOLIDIFY')
sol.thickness = 0.022
sol.offset = 1
sol.use_flip_normals = True
sol.use_rim = False
sol.material_offset = 3

# 灯光、相机、背景
world = bpy.data.worlds.new('W') if not scene.world else scene.world
scene.world = world
try:
    world.use_nodes = True
except Exception:
    pass
# 背景：相机看到暖色，但只给很弱的环境光（不然卡通光影会被洗平）
wn = world.node_tree
bg = next(n for n in wn.nodes if n.type == 'BACKGROUND')
bg.inputs['Color'].default_value = (*lin('#f6e3c4'), 1)
amb = wn.nodes.new('ShaderNodeBackground')
amb.inputs['Color'].default_value = (*lin('#f6e3c4'), 1)
amb.inputs['Strength'].default_value = 0.25
lp = wn.nodes.new('ShaderNodeLightPath')
mix = wn.nodes.new('ShaderNodeMixShader')
wout = next(n for n in wn.nodes if n.type == 'OUTPUT_WORLD')
wn.links.new(lp.outputs['Is Camera Ray'], mix.inputs[0])
wn.links.new(amb.outputs[0], mix.inputs[1])
wn.links.new(bg.outputs[0], mix.inputs[2])
wn.links.new(mix.outputs[0], wout.inputs['Surface'])

sun_d = bpy.data.lights.new('Sun', 'SUN')
sun_d.energy = 4.5
sun = bpy.data.objects.new('Sun', sun_d)
scene.collection.objects.link(sun)
sun.rotation_euler = Euler((math.radians(45), 0, math.radians(-120)))

cam_d = bpy.data.cameras.new('Cam')
cam_d.lens = 70
cam = bpy.data.objects.new('Cam', cam_d)
scene.collection.objects.link(cam)
cam.location = (2.1, -3.7, 1.55)
target = Vector((0, 0, 0.9))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam

r = scene.render
r.resolution_x, r.resolution_y = 600, 760
r.film_transparent = False
scene.view_settings.view_transform = 'Standard'
engine_ok = False
for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
    try:
        r.engine = eng
        engine_ok = True
        break
    except TypeError:
        continue
try:
    scene.eevee.taa_render_samples = 32
except Exception:
    pass

POSES = [('idle', 0), ('run', 0), ('attack', 2), ('celebrate', 0)]
tiles = []
for name, frame in POSES:
    act = bpy.data.actions[name]
    rig.animation_data.action = act
    if hasattr(rig.animation_data, 'action_slot') and len(getattr(act, 'slots', [])):
        rig.animation_data.action_slot = act.slots[0]  # Blender 4.4+ 要连「动画槽」一起换
    scene.frame_set(frame)
    path = os.path.join(PREV_DIR, f'_tile_{name}.png')
    r.filepath = path
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(path)
    px = np.empty(im.size[0] * im.size[1] * 4, np.float32)
    im.pixels.foreach_get(px)
    tiles.append(px.reshape(im.size[1], im.size[0], 4))
    bpy.data.images.remove(im)
    os.remove(path)
os.remove(os.path.join(PREV_DIR, '_face.png'))

sheet = np.concatenate(tiles, axis=1)
h, w = sheet.shape[:2]
out = bpy.data.images.new('sheet', w, h, alpha=False)
out.pixels.foreach_set(sheet.ravel())
out.filepath_raw = os.path.join(PREV_DIR, 'player.png')
out.file_format = 'PNG'
out.save()
print('[character] preview', out.filepath_raw)
