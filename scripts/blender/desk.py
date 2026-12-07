"""
迷你世界 · 第 1 关书桌道具 + 烘焙阴影（Blender 脚本自动生成）

用法：
  blender --background --factory-startup --python scripts/blender/desk.py

输出：
  art/models/desk_props.glb      所有道具合成一个模型（材质：Body 卡通上色、Glow 自己发光）
  public/models/desk_ao.png      书桌面上的接触阴影（道具底下、旁边的柔和暗影）
  art/previews/desk.png          预览图

重点：
- 位置和大小全部照游戏里原本的碰撞箱（world.js），所以玩法完全不变。
- 道具自己的角落暗部（AO）烘焙进顶点颜色；桌面的接触阴影烘焙成一张图。
- 这里的坐标都用「游戏坐标」写（Y 朝上、Z 朝玩家），T() 负责换成 Blender 坐标。
"""
import os, sys, math
import bpy
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, kit
importlib.reload(kit)
from kit import Creature, reset, lin, MODELS, PUBLIC_MODELS, PREVIEWS
from mathutils import Vector, Euler

PI = math.pi


def T(x, y, z):
    """游戏坐标 → Blender 坐标"""
    return (x, -z, y)


def S(sx, sy, sz):
    return (sx, sz, sy)


reset()
c = Creature('desk_props')

# 发光材质（手机屏幕、灯泡）：游戏里不受光影影响
glow = bpy.data.materials.new('Glow')
try:
    glow.use_nodes = True
except Exception:
    pass
_b = next(n for n in glow.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
_vc = glow.node_tree.nodes.new('ShaderNodeVertexColor')
_vc.layer_name = 'Col'
glow.node_tree.links.new(_vc.outputs['Color'], _b.inputs['Base Color'])


def glowing(ob):
    ob.data.materials[0] = glow
    return ob


# =====================================================================
#  书本楼梯（3 本书）
# =====================================================================
def book(cx, cy, cz, sx, sy, sz, cover, label):
    t = 0.14  # 封面厚度
    dark = '#' + ''.join(f'{int(int(cover[i:i + 2], 16) * 0.78):02x}' for i in (1, 3, 5))
    c.box(S(sx, t, sz), T(cx, cy - sy / 2 + t / 2, cz), bevel=0.05, color=cover)        # 底封面
    c.box(S(sx, t, sz), T(cx, cy + sy / 2 - t / 2, cz), bevel=0.05, color=cover)        # 顶封面
    c.box(S(sx, sy, 0.2), T(cx, cy, cz - sz / 2 + 0.1), bevel=0.08, color=dark)         # 书脊
    c.box(S(sx - 0.3, sy - 2 * t + 0.02, sz - 0.3), T(cx, cy, cz + 0.05), bevel=0.03, density=0.9, color='#fdf6e3')
    for k in (-1, 1):  # 书页的细纹
        c.box(S(sx - 0.28, 0.025, sz - 0.28), T(cx, cy + k * sy * 0.15, cz + 0.05), bevel=0, density=99, color='#e9dfc6')
    c.box(S(sx * 0.55, 0.03, sz * 0.32), T(cx, cy + sy / 2 + 0.005, cz + sz * 0.05), bevel=0.02, density=99, color=label)
    for k in (-1, 1):  # 标题横线
        c.box(S(sx * 0.4, 0.03, 0.08), T(cx, cy + sy / 2 + 0.015, cz + sz * 0.05 + k * sz * 0.06), bevel=0, density=99,
              color=dark)
    for k in (-0.3, 0.3):  # 书脊上的金色带
        c.box(S(sx * 0.9, sy * 0.12, 0.04), T(cx, cy + k * sy, cz - sz / 2 - 0.005), bevel=0, density=99, color='#ffd23f')


book(-10, 0.6, 0, 8, 1.2, 8, '#e2574c', '#fff3d6')
book(-9, 1.8, 0.5, 6, 1.2, 6, '#4c8fe2', '#fff3d6')
book(-7, 3.0, -0.3, 4.5, 1.2, 5, '#59c26a', '#fff3d6')

# =====================================================================
#  尺子桥
# =====================================================================
RX, RY, RZ, RL = -1.125, 3.75, 0, 9.25
c.box(S(RL, 0.3, 2.4), T(RX, RY, RZ), bevel=0.06, density=0.8, color='#ffd84a')
x0 = RX - RL / 2 + 0.35
for i in range(0, 35):
    x = x0 + i * 0.25
    if x > RX + RL / 2 - 0.3:
        break
    L = 0.7 if i % 4 == 0 else 0.45 if i % 2 == 0 else 0.3
    c.box(S(0.05, 0.03, L), T(x, RY + 0.15, RZ - 1.2 + 0.05 + L / 2), bevel=0, density=99, color='#5a4210')
c.cylinder(0.25, 0.32, T(RX + RL / 2 - 0.6, RY, RZ + 0.4), color='#c49a1d')  # 尺子尾巴的小孔

# =====================================================================
#  纸巾盒 + 冒出来的纸巾
# =====================================================================
TX, TY, TZ = 6, 1.95, 0
c.box(S(6, 3.9, 6), T(TX, TY, TZ), bevel=0.25, segs=3, density=0.6, color='#7ac8e8')
dots = [(-2.0, 1.0), (-0.5, -0.8), (1.2, 0.9), (2.0, -1.0), (0.2, 0.3), (-1.6, -1.1), (1.0, -0.2)]
for k, (u, v) in enumerate(dots):  # 四面的白色圆点
    r = 0.38 if k % 2 else 0.28
    c.sphere(r, T(TX + u * 0.9, TY + v * 0.9, TZ + 3.01), scale=(1, 0.25, 1), seg=12, rings=7, color='#e6f6fd')
    c.sphere(r, T(TX + u * 0.9, TY - v * 0.9, TZ - 3.01), scale=(1, 0.25, 1), seg=12, rings=7, color='#e6f6fd')
    c.sphere(r, T(TX + 3.01, TY + v * 0.9, TZ + u * 0.9), scale=(0.25, 1, 1), seg=12, rings=7, color='#e6f6fd')
    c.sphere(r, T(TX - 3.01, TY - v * 0.9, TZ - u * 0.9), scale=(0.25, 1, 1), seg=12, rings=7, color='#e6f6fd')
for (u, v) in ((2.0, -1.6), (1.0, 2.0), (-1.9, -1.8)):  # 顶面（避开蚂蚁和橡皮擦的位置）
    c.sphere(0.3, T(TX + u, TY + 1.955, TZ + v), scale=(1, 1, 0.25), seg=12, rings=7, color='#e6f6fd')
# 抽纸口（椭圆）+ 纸巾
c.sphere(1.0, T(4.4, 3.9, 1.8), scale=(1.4, 0.6, 0.06), rot=(0, 0, 0.5), seg=20, rings=7, color='#3b6f86')
tis = c.sphere(1.0, T(4.2, 4.6, 2.1), scale=(1.3, 0.75, 1.3), rot=(0.25, 0.4, 0.5), seg=20, rings=13, color='#ffffff')
rng = np.random.default_rng(3)
for v in tis.data.vertices:  # 皱皱的纸巾
    n = v.co - Vector(T(4.2, 4.5, 2.1))
    v.co += n.normalized() * float(rng.uniform(-0.12, 0.12))

# =====================================================================
#  铅笔（横躺，要跳过去）
# =====================================================================
PX, PY, PZ = 6, 0.45, 7
c.prism(6, 0.45, T(PX - 6, PY, PZ), T(PX + 6, PY, PZ), bevel=0.05, rings=10, color='#ffc531')
c.prism(6, 0.452, T(PX + 3.2, PY, PZ), T(PX + 3.9, PY, PZ), bevel=0.05, color='#2f8f5b')  # 绿色商标带
c.prism(6, 0.45, T(PX + 6, PY, PZ), T(PX + 7.1, PY, PZ), r2=0.13, bevel=0.02, color='#f3d1a0')  # 削好的木头
c.prism(12, 0.13, T(PX + 7.1, PY, PZ), T(PX + 7.45, PY, PZ), r2=0.02, bevel=0, color='#3a3a40')  # 笔芯
c.prism(16, 0.47, T(PX - 6.75, PY, PZ), T(PX - 6.0, PY, PZ), bevel=0.03, color='#c8d0d8')  # 金属箍
for k in range(3):
    c.prism(16, 0.49, T(PX - 6.62 + k * 0.22, PY, PZ), T(PX - 6.54 + k * 0.22, PY, PZ), bevel=0, color='#9aa3ad')
c.prism(16, 0.44, T(PX - 7.3, PY, PZ), T(PX - 6.75, PY, PZ), bevel=0.15, color='#ff8fb1')  # 粉红橡皮头

# =====================================================================
#  咖啡杯
# =====================================================================
MX, MZ = 12, -10
prof = [(0.0, 0.0), (2.15, 0.0), (2.32, 0.08), (2.4, 0.3)]
prof += [(2.4 + 0.1 * (h / 5.3), h) for h in np.linspace(0.6, 5.2, 10)]
prof += [(2.52, 5.38), (2.45, 5.5), (2.3, 5.45), (2.24, 5.3), (0.0, 5.3)]
c.lathe(prof, T(MX, 0, MZ), seg=40, color='#ffffff')
c.cylinder(2.23, 0.05, T(MX, 5.33, MZ), seg=40, color='#6b3e22')      # 咖啡
c.lathe([(1.4, 5.37), (1.9, 5.37), (2.1, 5.36)], T(MX, 0, MZ), seg=40, color='#c99a6c')  # 奶泡圈
c.lathe([(2.47, 3.1), (2.5, 3.15), (2.51, 3.85), (2.48, 3.9)], T(MX, 0, MZ), seg=40, color='#e2574c')  # 红条纹
# 爱心
c.sphere(0.35, T(MX - 0.2, 2.15, MZ + 2.42), scale=(1, 1, 0.2), rot=(PI / 2, 0, 0), seg=12, rings=7, color='#ff8fb1')
c.sphere(0.35, T(MX + 0.2, 2.15, MZ + 2.42), scale=(1, 1, 0.2), rot=(PI / 2, 0, 0), seg=12, rings=7, color='#ff8fb1')
c.box(S(0.5, 0.5, 0.07), T(MX, 1.95, MZ + 2.45), rot=(0, PI / 4, 0), bevel=0.03, density=99, color='#ff8fb1')
handle = [T(MX + 2.35 + 1.3 * math.sin(a), 2.9 + 1.3 * math.cos(a), MZ) for a in np.linspace(0.15, PI - 0.15, 14)]
c.tube(handle, 0.36, res=3, color='#ffffff')

# =====================================================================
#  便利贴（一叠）
# =====================================================================
NX, NY, NZ = 17, 0.75, -3
for k in range(9):
    tint = '#ffe970' if k % 2 else '#ffe05a'
    c.box(S(2.96, 0.16, 2.96), T(NX, 0.08 + k * 0.165, NZ), rot=(0, 0, 0.03 * ((k * 7) % 5 - 2)), bevel=0.03,
          density=99, color=tint)
# 最上面那张：画了一个笑脸
top = 1.5 + 0.02
for s in (-1, 1):
    c.sphere(0.14, T(NX + s * 0.45, top, NZ - 0.35), scale=(1, 0.2, 1), seg=10, rings=5, color='#3b6fd9')
c.tube([T(NX + 0.7 * math.cos(a), top + 0.01, NZ + 0.15 + 0.55 * math.sin(a)) for a in np.linspace(0.3, PI - 0.3, 10)],
       0.06, res=1, color='#3b6fd9')

# =====================================================================
#  手机（屏幕朝上）
# =====================================================================
FX, FY, FZ = -2, 0.2, -13
c.box(S(5, 0.4, 9), T(FX, FY, FZ), bevel=0.18, segs=3, density=0.8, color='#2b2b35')
glowing(c.box(S(4.4, 0.04, 8.2), T(FX, 0.41, FZ + 0.1), bevel=0.02, density=1.5, color='#6fd3ff'))
APP = ['#ff8a3d', '#59c26a', '#ffd23f', '#e2574c', '#b07cff', '#3d6fd9', '#ff8fb1', '#2fc4b2']
for row in range(4):
    for col in range(4):
        glowing(c.box(S(0.7, 0.04, 0.7), T(FX - 1.5 + col * 1.0, 0.44, FZ - 3.0 + row * 1.05), bevel=0.15, density=99,
                      color=APP[(row * 4 + col) % len(APP)]))
glowing(c.box(S(3.6, 0.04, 0.8), T(FX, 0.44, FZ + 3.4), bevel=0.3, density=99, color='#ffffff'))  # 底部的栏
c.box(S(1.2, 0.05, 0.18), T(FX, 0.42, FZ - 4.25), bevel=0.08, density=99, color='#111118')       # 听筒

# =====================================================================
#  台灯
# =====================================================================
LX, LZ = -27, -16
c.lathe([(0, 0.0), (2.6, 0.0), (2.62, 0.12), (2.45, 0.45), (2.2, 0.6), (0.4, 0.62), (0, 0.62)], T(LX, 0, LZ), seg=40,
        color='#5d6bd6')
c.cylinder(0.35, 0.5, T(LX, 0.85, LZ), seg=16, color='#4554b8')
c.prism(16, 0.25, T(LX, 0.6, LZ), T(LX, 12.6, LZ), bevel=0.0, rings=10, color='#5d6bd6')
c.sphere(0.5, T(LX, 12.6, LZ), seg=16, rings=11, color='#4554b8')
SHADE, BULB = Vector((-24, 12, -14)), Vector((-23.4, 10.8, -14))
d = (BULB - SHADE).normalized()
apex = SHADE - d * 1.9
c.prism(16, 0.22, T(LX, 12.6, LZ), T(*apex), bevel=0.0, rings=6, color='#5d6bd6')
c.sphere(0.4, T(*apex), seg=14, rings=9, color='#4554b8')
axis = Vector(T(*d))
c.lathe([(0.3, -0.05), (1.2, 0.9), (2.4, 2.4), (3.0, 3.4), (3.1, 3.55), (2.92, 3.5), (2.3, 2.45), (1.1, 0.95),
         (0.2, 0.1)], T(*apex), seg=36, axis=axis, color='#5d6bd6')
glowing(c.sphere(0.9, T(*BULB), seg=18, rings=13, color='#fff3b0'))

# =====================================================================
#  回形针（装饰）
# =====================================================================
def clip_path():
    pts = []
    def line(x, y0, y1, n=4):
        for t in np.linspace(0, 1, n, endpoint=False):
            pts.append((x, y0 + (y1 - y0) * t))
    def arc(cx, cy, r, a0, a1, n=8):
        for t in np.linspace(0, 1, n, endpoint=False):
            a = a0 + (a1 - a0) * t
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    line(0.25, -0.7, 0.8)
    arc(0, 0.8, 0.25, 0, PI)
    line(-0.25, 0.8, -1.0)
    arc(0.1, -1.0, 0.35, PI, 2 * PI)
    line(0.45, -1.0, 1.0)
    arc(0, 1.0, 0.45, 0, PI)
    line(-0.45, 1.0, -0.4, 3)
    pts.append((-0.45, -0.4))
    return pts


for x, z, r in ((-20, -4, 0.3), (0, 17, 1.4), (26, 16, 2.2), (-15, -18, 0.9)):
    pts = [T(x + u * math.cos(r) - v * math.sin(r), 0.07, z + u * math.sin(r) + v * math.cos(r)) for u, v in clip_path()]
    c.tube(pts, 0.07, res=1, color='#c8d0d8')

props = c.join()

# =====================================================================
#  烘焙：道具的角落暗部 → 顶点颜色；桌面的接触阴影 → 图片
# =====================================================================
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 160
world = scene.world or bpy.data.worlds.new('W')
scene.world = world
world.light_settings.distance = 4.0  # AO 只看附近 4 米

# 桌面（只用来接阴影，不导出）
import bmesh
bm = bmesh.new()
uvl = bm.loops.layers.uv.new('UVMap')
vs = [bm.verts.new(v) for v in ((-35, -22, 0), (35, -22, 0), (35, 22, 0), (-35, 22, 0))]
f = bm.faces.new(vs)
for l in f.loops:
    l[uvl].uv = ((l.vert.co.x + 35) / 70, (l.vert.co.y + 22) / 44)
dme = bpy.data.meshes.new('desk_top')
bm.to_mesh(dme)
bm.free()
desk = bpy.data.objects.new('desk_top', dme)
scene.collection.objects.link(desk)
dmat = bpy.data.materials.new('DeskAO')
try:
    dmat.use_nodes = True
except Exception:
    pass
AO_W, AO_H = 1024, 644
ao_img = bpy.data.images.new('desk_ao', AO_W, AO_H, alpha=False)
tex = dmat.node_tree.nodes.new('ShaderNodeTexImage')
tex.image = ao_img
dmat.node_tree.nodes.active = tex
dme.materials.append(dmat)

# 1) 道具 → 顶点颜色
me = props.data
ao_attr = me.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER')
me.color_attributes.active_color = ao_attr
bpy.ops.object.select_all(action='DESELECT')
props.select_set(True)
bpy.context.view_layer.objects.active = props
bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
col = me.color_attributes['Col']
n = len(col.data)
cv = np.empty(n * 4, np.float32)
av = np.empty(n * 4, np.float32)
col.data.foreach_get('color', cv)
ao_attr.data.foreach_get('color', av)
cv, av = cv.reshape(n, 4), av.reshape(n, 4)
k = 0.55 + 0.45 * av[:, :1]           # 最暗只到 55%，卡通风格不要太黑
is_glow = np.zeros(n, bool)
glow_idx = [i for i, m in enumerate(me.materials) if m and m.name == 'Glow']
for p in me.polygons:
    if p.material_index in glow_idx:
        is_glow[p.loop_start:p.loop_start + p.loop_total] = True
k[is_glow] = 1.0                        # 发光的东西不变暗
cv[:, :3] *= k
col.data.foreach_set('color', cv.ravel())
me.color_attributes.remove(me.color_attributes['AO'])
me.color_attributes.active_color = me.color_attributes['Col']
print(f'[bake] props AO: mean {float(av[:, 0].mean()):.2f}')

# 2) 桌面 → 图片
bpy.ops.object.select_all(action='DESELECT')
desk.select_set(True)
bpy.context.view_layer.objects.active = desk
bpy.ops.object.bake(type='AO', target='IMAGE_TEXTURES', margin=4)
px = np.empty(AO_W * AO_H * 4, np.float32)
ao_img.pixels.foreach_get(px)
px = px.reshape(AO_H, AO_W, 4)
v = 1 - 0.55 * np.clip(1 - px[..., 0], 0, 1) ** 0.6   # 阴影晕开得更宽，最暗 45%
px[..., 0] = px[..., 1] = px[..., 2] = v
px[..., 3] = 1
ao_img.pixels.foreach_set(px.ravel())
# 存成灰阶 PNG（只有一个颜色通道，档案小三分之二）
ims = scene.render.image_settings
ims.file_format, ims.color_mode, ims.color_depth, ims.compression = 'PNG', 'BW', '8', 100
ao_img.save_render(os.path.join(PUBLIC_MODELS, 'desk_ao.png'), scene=scene)
print(f'[bake] desk AO saved, min {float(v.min()):.2f}')

# =====================================================================
#  导出
# =====================================================================
bpy.ops.object.select_all(action='DESELECT')
props.select_set(True)
bpy.context.view_layer.objects.active = props
path = os.path.join(MODELS, 'desk_props.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=False,
                          export_animations=False, export_yup=True, export_vertex_color='MATERIAL',
                          export_cameras=False, export_lights=False)
print(f'[desk_props] exported {os.path.getsize(path) // 1024} KB')

if '--no-preview' in sys.argv:
    sys.exit(0)

# =====================================================================
#  预览图
# =====================================================================
# 桌面：木头色 × 烘焙阴影
nt = dmat.node_tree
for nd in list(nt.nodes):
    if nd != tex:
        nt.nodes.remove(nd)
out = nt.nodes.new('ShaderNodeOutputMaterial')
mul = nt.nodes.new('ShaderNodeMix')
mul.data_type = 'RGBA'
mul.blend_type = 'MULTIPLY'
mul.inputs['Factor'].default_value = 1
mul.inputs[6].default_value = (*lin('#d9a066'), 1)
emi = nt.nodes.new('ShaderNodeEmission')
nt.links.new(tex.outputs['Color'], mul.inputs[7])
nt.links.new(mul.outputs[2], emi.inputs['Color'])
nt.links.new(emi.outputs[0], out.inputs['Surface'])
# 发光材质
gn = glow.node_tree
gn.nodes.clear()
g_out = gn.nodes.new('ShaderNodeOutputMaterial')
g_emi = gn.nodes.new('ShaderNodeEmission')
g_vc = gn.nodes.new('ShaderNodeVertexColor')
g_vc.layer_name = 'Col'
gn.links.new(g_vc.outputs['Color'], g_emi.inputs['Color'])
gn.links.new(g_emi.outputs[0], g_out.inputs['Surface'])
tile = kit.preview([(props, 0.05)], os.path.join(PREVIEWS, '_desk.png'), size=(1600, 900),
                   cam_loc=T(-38, 22, 30), target=T(0, 0, -2), lens=32)
kit.save_sheet([tile], os.path.join(PREVIEWS, 'desk.png'))
