"""
迷你世界 · 昆虫和 Boss（Blender 脚本自动生成）

用法：
  blender --background --factory-startup --python scripts/blender/insects.py

输出：
  art/models/ant.glb          蚂蚁      动作：idle walk attack die
  art/models/ladybug.glb      瓢虫      动作：idle walk attack die（攻击时会打开翅膀壳）
  art/models/beetle.glb       独角仙大王 动作：idle walk attack windup charge die（戴皇冠、冲撞时翅膀展开）
  art/previews/insects.png    预览图
"""
import os, sys, math
import bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, kit
importlib.reload(kit)
from kit import Creature, reset, walk_pose, curl_legs, leg_rot, preview, save_sheet, PREVIEWS

PI = math.pi
tiles = []


def merge(*dicts):
    out = {}
    for d in dicts:
        out.update(d)
    return out


def legs_spec(xh, zh, ys, xk, zk, xf, spread):
    """6 只脚的 (名字, 髋, 膝, 脚)；ys = 前/中/后 三对脚的位置"""
    out = []
    for i, y in enumerate(ys):
        dy = (-1, 0, 1)[i] * spread
        for s, side in ((1, 'L'), (-1, 'R')):
            out.append((f'leg{i + 1}{side}', (s * xh, y, zh), (s * xk, y + dy * 0.4, zk), (s * xf, y + dy, 0.03)))
    return out


def leg_bones(spec, parent='body'):
    return [(n, parent, h, f) for n, h, k, f in spec]


# =====================================================================
#  蚂蚁
# =====================================================================
def build_ant():
    reset()
    c = Creature('ant')
    BR, DK, MD = '#8a4526', '#3e2014', '#2a140c'
    # 头 + 大眼睛 + 大颚 + 触角
    c.sphere(0.27, (0, -0.4, 0.5), scale=(1, 0.95, 0.92), seg=20, rings=13, bone='head', color=BR)
    for s in (1, -1):
        c.eye((s * 0.12, -0.6, 0.56), 0.1, (s * 0.35, -1, 0.1), bone='head')
        c.sphere(0.045, (s * 0.2, -0.58, 0.42), scale=(1, 0.6, 0.7), seg=8, rings=5, bone='head', color='#ff9a8a')
        c.capsule(0.035, (s * 0.09, -0.6, 0.36), (s * 0.03, -0.7, 0.33), taper=0.5, bone='head', color=MD)
        side = 'L' if s > 0 else 'R'
        c.chain([(s * 0.08, -0.5, 0.7), (s * 0.16, -0.56, 0.86), (s * 0.24, -0.68, 0.96)], [0.02, 0.018, 0.016],
                bone=f'ant_{side}', color=DK)
        c.sphere(0.045, (s * 0.24, -0.68, 0.96), seg=8, rings=5, bone=f'ant_{side}', color=DK)
    # 胸、腰、肚子（肚子上两条亮色纹）
    c.sphere(0.16, (0, -0.05, 0.4), scale=(0.9, 1.25, 0.85), bone='body', color=BR)
    c.sphere(0.07, (0, 0.15, 0.41), seg=10, rings=7, bone='body', color=DK)
    ABD = ((0, 0.52, 0.47), (0.29, 0.39, 0.27))
    c.sphere(1.0, ABD[0], scale=ABD[1], seg=20, rings=13, bone='abd', color=BR)
    for y in (0.0, 0.35):
        c.decal(ABD[0], ABD[1], (0, y, 1), (0.2, 0.05), thick=0.3, bone='abd', color='#b0623a')
    spec = legs_spec(0.1, 0.36, (-0.13, -0.02, 0.09), 0.3, 0.5, 0.46, 0.25)
    for n, h, k, f in spec:
        c.leg(n, h, k, f, 0.03, 0.025, DK)
    c.build([
        ('root', None, (0, 0, 0), (0, 0, 0.15)),
        ('body', 'root', (0, 0.1, 0.4), (0, -0.2, 0.42)),
        ('head', 'body', (0, -0.22, 0.45), (0, -0.6, 0.5)),
        ('ant_L', 'head', (0.08, -0.5, 0.7), (0.24, -0.68, 0.96)),
        ('ant_R', 'head', (-0.08, -0.5, 0.7), (-0.24, -0.68, 0.96)),
        ('abd', 'body', (0, 0.15, 0.4), (0, 0.85, 0.5)),
        *leg_bones(spec),
    ])

    def ants(a):
        return {'ant_L': (a * 0.5, 0, a), 'ant_R': (-a * 0.5, 0, -a)}
    c.action('idle', [
        (0, merge(ants(0.15)), (0, 0, 0)),
        (24, merge(ants(-0.15), {'abd': (0.08, 0, 0), 'head': (0, 0.08, 0)}), (0, 0, -0.01)),
        (48, merge(ants(0.15)), (0, 0, 0)),
    ])
    frames = []
    for i in range(9):
        p = i / 8
        bob = 0.025 * abs(math.sin(2 * PI * p))
        frames.append((p * 16, merge(walk_pose(p, 0.4, 0.45), ants(0.12 * math.cos(2 * PI * p)),
                                     {'body': (0, 0.06 * math.sin(2 * PI * p), 0), 'abd': (0, 0, 0.1 * math.sin(2 * PI * p))}),
                       (0, 0, bob)))
    c.action('walk', frames)
    c.action('attack', [
        (0, {}, (0, 0, 0)),
        (3, merge({'body': (-0.3, 0, 0), 'head': (-0.2, 0, 0), 'abd': (-0.15, 0, 0)}, ants(0.3)), (0, 0.08, 0.02)),
        (6, merge({'body': (0.2, 0, 0), 'head': (0.25, 0, 0), 'abd': (0.25, 0, 0)}, ants(-0.2)), (0, -0.12, 0)),
        (12, {}, (0, 0, 0)),
    ])
    c.action('die', [
        (0, {}, (0, 0, 0)),
        (5, merge({'root': (0, PI / 2, 0)}, curl_legs(0.6)), (0, 0, 0.45)),
        (11, merge({'root': (0, PI * 0.98, 0)}, curl_legs(1.1), ants(0.4)), (0, 0, 0.8)),
        (18, merge({'root': (0, PI, 0)}, curl_legs(1.2), ants(0.5)), (0, 0, 0.75)),
    ])
    c.export()
    c.use('walk', 2)
    tiles.append(preview([(c.mesh, 0.012)], os.path.join(PREVIEWS, '_ant.png'), cam_loc=(1.4, -2.6, 1.3),
                         target=(0, 0, 0.42), lens=50))


# =====================================================================
#  瓢虫
# =====================================================================
def build_ladybug():
    reset()
    c = Creature('ladybug')
    RED, BK, WH = '#e8302a', '#1d1a1f', '#ffffff'
    SH = ((0, 0.05, 0.22), (0.62, 0.72, 0.55))
    # 底盘
    c.sphere(1.0, (0, 0, 0.24), scale=(0.55, 0.66, 0.24), seg=20, rings=11, bone='body', color=BK)
    # 左右两片壳（各绑一根骨头，攻击时会打开）
    for s, side in ((1, 'L'), (-1, 'R')):
        c.sphere(1.0, (s * 0.008 + SH[0][0], SH[0][1], SH[0][2]), scale=SH[1], seg=28, rings=15,
                 bone=f'shell_{side}', color=RED, keep=lambda co, s=s: co.z >= -0.12 and s * co.x >= -1e-4)
        for d in ((0.4, -0.35, 0.85), (0.62, 0.2, 0.75), (0.3, 0.62, 0.72), (0.82, -0.15, 0.45), (0.65, 0.62, 0.35)):
            c.decal(SH[0], SH[1], (s * d[0], d[1], d[2]), 0.11 if d[2] > 0.6 else 0.09, bone=f'shell_{side}', color=BK,
                    push=0.003)
        c.decal(SH[0], SH[1], (s * 0.38, -0.1, 0.92), (0.07, 0.16), thick=0.3, bone=f'shell_{side}', color='#ff8a7a',
                push=0.004)
    # 前胸（黑色，两块白斑）
    c.sphere(1.0, (0, -0.52, 0.3), scale=(0.42, 0.24, 0.26), seg=20, rings=11, bone='body', color=BK)
    for s in (1, -1):
        c.decal((0, -0.52, 0.3), (0.42, 0.24, 0.26), (s * 0.55, -0.6, 0.55), 0.09, bone='body', color=WH, push=0.003)
    # 头、大眼睛、腮红、短触角
    c.sphere(0.24, (0, -0.72, 0.28), scale=(1, 0.85, 0.85), seg=18, rings=11, bone='head', color=BK)
    for s, side in ((1, 'L'), (-1, 'R')):
        c.eye((s * 0.11, -0.88, 0.34), 0.1, (s * 0.3, -1, 0.05), bone='head')
        c.sphere(0.045, (s * 0.18, -0.86, 0.21), scale=(1, 0.6, 0.7), seg=8, rings=5, bone='head', color='#ff8fa0')
        c.chain([(s * 0.07, -0.82, 0.44), (s * 0.12, -0.92, 0.55), (s * 0.17, -1.0, 0.6)], [0.018, 0.016, 0.014],
                bone=f'ant_{side}', color=BK)
        c.sphere(0.04, (s * 0.17, -1.0, 0.6), seg=8, rings=5, bone=f'ant_{side}', color=BK)
    spec = legs_spec(0.25, 0.2, (-0.25, 0.0, 0.25), 0.5, 0.3, 0.62, 0.22)
    for n, h, k, f in spec:
        c.leg(n, h, k, f, 0.035, 0.03, BK)
    c.build([
        ('root', None, (0, 0, 0), (0, 0, 0.15)),
        ('body', 'root', (0, 0.3, 0.25), (0, -0.3, 0.25)),
        ('head', 'body', (0, -0.55, 0.28), (0, -0.9, 0.3)),
        ('ant_L', 'head', (0.07, -0.82, 0.44), (0.17, -1.0, 0.6)),
        ('ant_R', 'head', (-0.07, -0.82, 0.44), (-0.17, -1.0, 0.6)),
        ('shell_L', 'body', (0.03, -0.45, 0.6), (0.03, 0.5, 0.6)),
        ('shell_R', 'body', (-0.03, -0.45, 0.6), (-0.03, 0.5, 0.6)),
        *leg_bones(spec),
    ])

    def ants(a):
        return {'ant_L': (a * 0.5, 0, a), 'ant_R': (-a * 0.5, 0, -a)}

    def shells(open_, lift):
        return {'shell_L': (lift, -open_, 0), 'shell_R': (lift, open_, 0)}
    c.action('idle', [
        (0, merge(ants(0.15), shells(0, 0)), (0, 0, 0)),
        (30, merge(ants(-0.15), shells(0.04, 0.03), {'head': (0.06, 0, 0.08)}), (0, 0, -0.008)),
        (60, merge(ants(0.15), shells(0, 0)), (0, 0, 0)),
    ])
    frames = []
    for i in range(9):
        p = i / 8
        frames.append((p * 16, merge(walk_pose(p, 0.32, 0.4), ants(0.1 * math.cos(2 * PI * p)),
                                     {'body': (0, 0.05 * math.sin(2 * PI * p), 0)}),
                       (0, 0, 0.02 * abs(math.sin(2 * PI * p)))))
    c.action('walk', frames)
    c.action('attack', [
        (0, {}, (0, 0, 0)),
        (3, merge({'body': (-0.25, 0, 0), 'head': (-0.15, 0, 0)}, shells(0.55, 0.35), ants(0.3)), (0, 0.06, 0.04)),
        (6, merge({'body': (0.15, 0, 0), 'head': (0.2, 0, 0)}, shells(0.6, 0.4), ants(-0.2)), (0, -0.15, 0)),
        (12, {}, (0, 0, 0)),
    ])
    c.action('die', [
        (0, {}, (0, 0, 0)),
        (5, merge({'root': (0, PI / 2, 0)}, curl_legs(0.6), shells(0.3, 0)), (0, 0, 0.5)),
        (11, merge({'root': (0, PI * 0.98, 0)}, curl_legs(1.1), ants(0.4)), (0, 0, 0.6)),
        (18, merge({'root': (0, PI, 0)}, curl_legs(1.2), ants(0.5)), (0, 0, 0.55)),
    ])
    c.export()
    c.use('attack', 4)
    tiles.append(preview([(c.mesh, 0.016)], os.path.join(PREVIEWS, '_ladybug.png'), cam_loc=(1.9, -3.3, 1.8),
                         target=(0, -0.05, 0.38), lens=50))


# =====================================================================
#  独角仙大王（Boss）
# =====================================================================
def build_beetle():
    reset()
    c = Creature('beetle')
    SHELL, SH_DK, BODY, HORN = '#2e6b55', '#1f4a3b', '#1b2e25', '#24392f'
    SC = ((0, 0.35, 1.0), (1.2, 1.25, 0.75))
    c.sphere(1.0, (0, 0.05, 0.85), scale=(0.95, 1.35, 0.45), seg=24, rings=13, bone='body', color=BODY)
    # 翅膀（收在壳下面，冲撞时展开）
    for s, side in ((1, 'L'), (-1, 'R')):
        c.sphere(1.0, (s * 0.45, 0.2, 1.4), scale=(0.4, 0.85, 0.03), rot=(0, 0, s * -0.12), seg=16, rings=9,
                 bone=f'wing_{side}', color='#d6ecff')
    # 左右壳 + 高光 + 壳边
    for s, side in ((1, 'L'), (-1, 'R')):
        c.sphere(1.0, (s * 0.012, SC[0][1], SC[0][2]), scale=SC[1], seg=32, rings=17, bone=f'shell_{side}', color=SHELL,
                 keep=lambda co, s=s: co.z >= -0.12 and s * co.x >= -1e-4)
        c.decal(SC[0], SC[1], (s * 0.42, -0.1, 0.9), (0.13, 0.55), thick=0.15, bone=f'shell_{side}', color='#69b293',
                push=0.004)
        c.decal(SC[0], SC[1], (s * 0.55, 0.45, 0.7), (0.07, 0.07), thick=0.3, bone=f'shell_{side}', color='#8fd0b2',
                push=0.004)
    # 前胸盾 + 前胸小角
    PN = ((0, -0.82, 1.12), (0.95, 0.55, 0.6))
    c.sphere(1.0, PN[0], scale=PN[1], seg=28, rings=15, bone='body', color=SH_DK)
    c.decal(PN[0], PN[1], (0.35, -0.3, 0.88), (0.12, 0.08), thick=0.3, bone='body', color='#4f8f74', push=0.004)
    c.chain([(0, -0.95, 1.65), (0, -1.35, 1.85), (0, -1.68, 1.78)], [0.13, 0.08, 0.04], bone='body', color=HORN)
    # 头、怒眉大眼、大颚
    c.sphere(0.55, (0, -1.55, 0.95), scale=(1, 0.9, 0.85), seg=24, rings=13, bone='head', color=BODY)
    for s in (1, -1):
        c.eye((s * 0.3, -1.93, 1.1), 0.16, (s * 0.3, -1, 0.05), pupil='#ff3020', bone='head')
        c.capsule(0.045, (s * 0.48, -1.95, 1.34), (s * 0.14, -2.06, 1.24), bone='head', color='#0e1713')
        c.capsule(0.06, (s * 0.2, -1.95, 0.72), (s * 0.06, -2.15, 0.7), taper=0.4, bone='head', color=HORN)
    # 大角（往上弯，顶端分叉）
    c.chain([(0, -1.85, 1.15), (0, -2.2, 1.55), (0, -2.33, 2.05), (0, -2.2, 2.42)], [0.22, 0.17, 0.12, 0.08],
            bone='head', color=HORN, seg=14, rings=9)
    for s in (1, -1):
        c.capsule(0.07, (0, -2.2, 2.42), (s * 0.16, -2.05, 2.62), taper=0.4, bone='head', color=HORN)
    # 小皇冠（大王！）
    CR = (0, -1.32, 1.42)
    c.cylinder(0.2, 0.12, CR, rot=(0.35, 0.15, 0), seg=16, bone='head', color='#ffd23f')
    from mathutils import Euler, Vector
    R = Euler((0.35, 0.15, 0)).to_matrix()
    for k in range(5):
        a = 2 * PI * k / 5 + PI / 2
        base = Vector(CR) + R @ Vector((0.19 * math.cos(a), 0.19 * math.sin(a), 0.06))
        c.cone(0.055, base, base + R @ Vector((0, 0, 0.16)), seg=6, bone='head', color='#ffd23f')
        c.sphere(0.03, base + R @ Vector((0, 0, 0.17)), seg=6, rings=5, bone='head', color='#fff2a8')
    c.sphere(0.05, Vector(CR) + R @ Vector((0, -0.2, 0)), seg=8, rings=5, bone='head', color='#e8302a')
    # 粗腿 + 小刺
    spec = legs_spec(0.55, 0.75, (-0.9, -0.1, 0.7), 1.25, 1.15, 1.6, 0.3)
    for n, h, k, f in spec:
        c.leg(n, h, k, f, 0.085, 0.07, BODY, spike=0.16)
    c.build([
        ('root', None, (0, 0, 0), (0, 0, 0.5)),
        ('body', 'root', (0, 0.8, 0.95), (0, -0.8, 0.95)),
        ('head', 'body', (0, -1.2, 1.0), (0, -2.0, 1.1)),
        ('shell_L', 'body', (0.03, -0.75, 1.62), (0.03, 1.2, 1.62)),
        ('shell_R', 'body', (-0.03, -0.75, 1.62), (-0.03, 1.2, 1.62)),
        ('wing_L', 'body', (0.15, -0.55, 1.42), (0.6, 0.9, 1.42)),
        ('wing_R', 'body', (-0.15, -0.55, 1.42), (-0.6, 0.9, 1.42)),
        *leg_bones(spec),
    ])

    def shells(open_, lift):
        return {'shell_L': (lift, -open_, 0), 'shell_R': (lift, open_, 0)}

    def wings(spread, flap):
        return {'wing_L': (0, -flap, -spread), 'wing_R': (0, flap, spread)}
    c.action('idle', [
        (0, {'head': (0, 0, 0.06)}, (0, 0, 0)),
        (30, merge({'head': (-0.06, 0, -0.06), 'body': (-0.03, 0, 0)}, shells(0.03, 0.02)), (0, 0, 0.03)),
        (60, {'head': (0, 0, 0.06)}, (0, 0, 0)),
    ])
    frames = []
    for i in range(9):
        p = i / 8
        frames.append((p * 20, merge(walk_pose(p, 0.28, 0.32), {'body': (0, 0.05 * math.sin(2 * PI * p), 0),
                                                               'head': (0, 0, -0.06 * math.sin(2 * PI * p))}),
                       (0, 0, 0.05 * abs(math.sin(2 * PI * p)))))
    c.action('walk', frames)
    c.action('attack', [
        (0, {}, (0, 0, 0)),
        (4, {'head': (0.35, 0, 0), 'body': (0.12, 0, 0)}, (0, 0.1, 0)),
        (7, {'head': (-0.55, 0, 0), 'body': (-0.18, 0, 0)}, (0, -0.3, 0.1)),
        (16, {}, (0, 0, 0)),
    ])

    def paw(up):
        a = leg_rot('leg1L', 0.5 if up else 0.2, 0.75 if up else 0.15)
        b = leg_rot('leg1R', 0.2 if up else 0.5, 0.15 if up else 0.75)
        return {'leg1L': a, 'leg1R': b}
    rear = {'body': (-0.25, 0, 0), 'head': (-0.25, 0, 0)}
    c.action('windup', [
        (0, merge(rear, paw(True), shells(0.12, 0.05)), (0, 0.15, 0.05)),
        (6, merge(rear, paw(False), shells(0.18, 0.08), {'head': (-0.3, 0, 0.05)}), (0, 0.18, 0.02)),
        (12, merge(rear, paw(True), shells(0.12, 0.05)), (0, 0.15, 0.05)),
    ])
    frames = []
    for i in range(9):
        p = i / 8
        frames.append((p * 10, merge(walk_pose(p, 0.5, 0.5), {'body': (0.12, 0, 0), 'head': (0.3, 0, 0)},
                                     shells(0.75, 0.45), wings(0.95, 0.45 * math.sin(4 * PI * p))),
                       (0, 0, 0.08 * abs(math.sin(2 * PI * p)))))
    c.action('charge', frames)
    c.action('die', [
        (0, {}, (0, 0, 0)),
        (7, merge({'root': (0, PI / 2, 0)}, curl_legs(0.6), shells(0.3, 0)), (0, 0, 1.2)),
        (15, merge({'root': (0, PI * 0.98, 0)}, curl_legs(1.1)), (0, 0, 1.9)),
        (24, merge({'root': (0, PI, 0)}, curl_legs(1.2)), (0, 0, 1.8)),
    ])
    c.export()
    c.use('walk', 2)
    tiles.append(preview([(c.mesh, 0.035)], os.path.join(PREVIEWS, '_beetle.png'), cam_loc=(4.6, -7.6, 3.6),
                         target=(0, -0.3, 1.1), lens=50))


build_ant()
build_ladybug()
build_beetle()
save_sheet(tiles, os.path.join(PREVIEWS, 'insects.png'))
