"""
迷你世界 · Blender 共用工具（建模 / 骨架 / 动画 / 导出 / 预览）

所有零件都用「顶点颜色」上色，整只角色只有一个材质 Body，
每个零件整块绑在一根骨头上（玩偶/玩具的感觉，也最省效能）。
坐标：Blender 里面向 -Y、Z 朝上；导出 glTF 后面向 +Z、Y 朝上（对上游戏）。
"""
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector, Euler, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
MODELS = os.path.join(ROOT, 'art', 'models')        # Blender 原始模型（没压缩）
PUBLIC_MODELS = os.path.join(ROOT, 'public', 'models')  # 游戏用的（npm run models 压缩后放这里）
PREVIEWS = os.path.join(ROOT, 'art', 'previews')
os.makedirs(MODELS, exist_ok=True)
os.makedirs(PUBLIC_MODELS, exist_ok=True)
os.makedirs(PREVIEWS, exist_ok=True)


def srgb(h):
    return tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))


def lin(h):
    return tuple((c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb(h))


def reset():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.armatures, bpy.data.actions,
                 bpy.data.images, bpy.data.lights, bpy.data.cameras):
        for d in list(coll):
            coll.remove(d)
    bpy.context.scene.render.fps = 30


def body_material():
    m = bpy.data.materials.get('Body')
    if m:
        return m
    m = bpy.data.materials.new('Body')
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = 0.8
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    return m


def surface(center, radii, d):
    """椭球表面上的一点和法线（d = 方向）"""
    d = Vector(d).normalized()
    p = Vector(center) + Vector((d.x * radii[0], d.y * radii[1], d.z * radii[2]))
    n = Vector((d.x / radii[0], d.y / radii[1], d.z / radii[2])).normalized()
    return p, n


def basis_from(z_axis, hint=Vector((0, 0, 1))):
    """让局部 Z 轴对准某个方向的旋转矩阵"""
    z = Vector(z_axis).normalized()
    x = hint.cross(z)
    if x.length < 1e-4:
        x = Vector((1, 0, 0)).cross(z)
    x.normalize()
    y = z.cross(x)
    return Matrix((x, y, z)).transposed()


class Creature:
    def __init__(self, name):
        self.name = name
        self.parts = []
        self.mat = body_material()

    # ---------- 零件 ----------
    def _finish(self, bm, bone, color):
        me = bpy.data.meshes.new(f'{self.name}_part')
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(me.name, me)
        bpy.context.scene.collection.objects.link(ob)
        me.materials.append(self.mat)
        for p in me.polygons:
            p.use_smooth = True
        attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        c = lin(color)
        for d in attr.data:
            d.color = (*c, 1.0)
        vg = ob.vertex_groups.new(name=bone)
        vg.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
        self.parts.append(ob)
        return ob

    @staticmethod
    def _xform(bm, loc, rot, scale, basis):
        R = basis.to_4x4() if basis is not None else Euler(rot).to_matrix().to_4x4()
        M = Matrix.Translation(Vector(loc)) @ R @ Matrix.Diagonal((*scale, 1))
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)

    def sphere(self, r, loc, scale=(1, 1, 1), rot=(0, 0, 0), seg=16, rings=11, stretch=0.0, taper=1.0,
               bone='body', color='#ffffff', basis=None, keep=None):
        """球；rings 单数时拉长(stretch)就是胶囊；taper 让一头变细；keep(co) 决定留下哪些点"""
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
        if keep is not None:
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep(v.co / r)], context='VERTS')
        if stretch:
            for v in bm.verts:
                if v.co.z > 1e-6:
                    v.co.z += stretch / 2
                elif v.co.z < -1e-6:
                    v.co.z -= stretch / 2
        if taper != 1.0:
            h = stretch / 2 + r
            for v in bm.verts:
                k = 1 + (taper - 1) * (v.co.z + h) / (2 * h)
                v.co.x *= k
                v.co.y *= k
        self._xform(bm, loc, rot, scale, basis)
        return self._finish(bm, bone, color)

    def capsule(self, r, a, b, taper=1.0, seg=10, rings=7, **kw):
        """从 a 到 b 的胶囊（taper<1 越往 b 越细）"""
        a, b = Vector(a), Vector(b)
        d = b - a
        basis = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix()
        return self.sphere(r, (a + b) / 2, stretch=d.length, taper=taper, basis=basis, seg=seg, rings=rings, **kw)

    def chain(self, pts, radii, **kw):
        """一串胶囊连起来（弯弯的角、触角）"""
        for i in range(len(pts) - 1):
            self.capsule(radii[i], pts[i], pts[i + 1], taper=radii[i + 1] / radii[i], **kw)

    def cone(self, r, a, b, seg=10, bone='body', color='#ffffff'):
        a, b = Vector(a), Vector(b)
        d = b - a
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=0.0, depth=d.length)
        basis = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix()
        self._xform(bm, (a + b) / 2, (0, 0, 0), (1, 1, 1), basis)
        return self._finish(bm, bone, color)

    def cylinder(self, r, depth, loc, rot=(0, 0, 0), seg=16, bone='body', color='#ffffff'):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r, depth=depth)
        self._xform(bm, loc, rot, (1, 1, 1), None)
        return self._finish(bm, bone, color)

    def box(self, size, loc, rot=(0, 0, 0), bevel=0.08, segs=2, density=0.7, bone='body', color='#ffffff'):
        """圆角盒子；density = 每隔多少米切一刀（烘焙阴影要够多的点）"""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        for axis in range(3):
            cuts = max(0, min(16, int(size[axis] / density)))
            if cuts:
                edges = [e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co)[axis]) > 1e-6]
                bmesh.ops.subdivide_edges(bm, edges=edges, cuts=cuts, use_grid_fill=True)
        if bevel > 0:
            sharp = [e for e in bm.edges if not e.is_manifold or e.calc_face_angle(0) > 0.5]
            bmesh.ops.bevel(bm, geom=sharp, offset=bevel, segments=segs, affect='EDGES', profile=0.5, clamp_overlap=True)
        self._xform(bm, loc, rot, (1, 1, 1), None)
        return self._finish(bm, bone, color)

    def prism(self, sides, r, a, b, bevel=0.04, rings=1, bone='body', color='#ffffff', r2=None):
        """多边形柱（六角铅笔）；r2 = 另一头的半径"""
        a, b = Vector(a), Vector(b)
        d = b - a
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=sides, radius1=r,
                              radius2=r if r2 is None else r2, depth=d.length)
        if rings > 1:
            side_edges = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1e-6]
            bmesh.ops.subdivide_edges(bm, edges=side_edges, cuts=rings - 1, use_grid_fill=True)
        if bevel > 0:
            sharp = [e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > 0.5]
            bmesh.ops.bevel(bm, geom=sharp, offset=bevel, segments=2, affect='EDGES', profile=0.5, clamp_overlap=True)
        basis = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix()
        self._xform(bm, (a + b) / 2, (0, 0, 0), (1, 1, 1), basis)
        return self._finish(bm, bone, color)

    def lathe(self, profile, loc, seg=32, axis=None, bone='body', color='#ffffff'):
        """车床：profile = [(半径, 高度), ...] 绕 Z 轴转一圈（杯子、灯罩）"""
        bm = bmesh.new()
        vs = [bm.verts.new((r, 0, z)) for r, z in profile]
        es = [bm.edges.new((vs[i], vs[i + 1])) for i in range(len(vs) - 1)]
        bmesh.ops.spin(bm, geom=vs + es, cent=(0, 0, 0), axis=(0, 0, 1), angle=2 * math.pi, steps=seg,
                       use_duplicate=False)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        basis = None if axis is None else Vector((0, 0, 1)).rotation_difference(Vector(axis).normalized()).to_matrix()
        self._xform(bm, loc, (0, 0, 0), (1, 1, 1), basis)
        return self._finish(bm, bone, color)

    def tube(self, pts, r, closed=False, res=2, bone='body', color='#ffffff'):
        """沿着一串点的圆管（回形针、杯子把手）"""
        cu = bpy.data.curves.new('tube', 'CURVE')
        cu.dimensions = '3D'
        cu.bevel_depth = r
        cu.bevel_resolution = res
        cu.use_fill_caps = True
        sp = cu.splines.new('POLY')
        sp.points.add(len(pts) - 1)
        for p, q in zip(sp.points, pts):
            p.co = (*q, 1)
        sp.use_cyclic_u = closed
        ob = bpy.data.objects.new('tube', cu)
        bpy.context.scene.collection.objects.link(ob)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        bpy.data.objects.remove(ob)
        bpy.data.curves.remove(cu)
        bm = bmesh.new()
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        return self._finish(bm, bone, color)

    def join(self):
        """不用骨架的静态道具：全部合成一个网格"""
        with bpy.context.temp_override(active_object=self.parts[0], selected_editable_objects=self.parts,
                                       selected_objects=self.parts):
            bpy.ops.object.join()
        mesh = self.parts[0]
        mesh.name = mesh.data.name = self.name
        mesh.data.color_attributes.active_color = mesh.data.color_attributes['Col']
        tris = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
        print(f'[{self.name}] verts={len(mesh.data.vertices)} tris={tris}')
        self.mesh = mesh
        return mesh

    def decal(self, center, radii, d, size, thick=0.25, bone='body', color='#111111', push=0.0):
        """贴在椭球表面的扁圆点（瓢虫斑点、高光）"""
        p, n = surface(center, radii, d)
        sx, sy = (size, size) if not isinstance(size, tuple) else size
        return self.sphere(1.0, p + n * push, scale=(sx, sy, sx * thick), basis=basis_from(n), seg=12, rings=7,
                           bone=bone, color=color)

    def eye(self, center, r, look, pupil='#141414', bone='head', white='#ffffff'):
        """卡通大眼睛：眼白 + 瞳孔 + 高光"""
        c, d = Vector(center), Vector(look).normalized()
        self.sphere(r, c, seg=14, rings=9, bone=bone, color=white)
        self.sphere(r * 0.62, c + d * r * 0.5, seg=12, rings=9, bone=bone, color=pupil)
        up = Vector((0, 0, 1))
        side = d.cross(up).normalized()
        self.sphere(r * 0.2, c + d * r * 0.98 + up * r * 0.28 + side * r * 0.2, seg=8, rings=5, bone=bone, color='#ffffff')

    def leg(self, bone, hip, knee, foot, r1, r2, color, spike=None):
        """昆虫的脚：大腿 + 小腿 + 脚掌（整只绑在一根骨头上）"""
        self.capsule(r1, hip, knee, taper=0.85, bone=bone, color=color)
        self.capsule(r2, knee, foot, taper=0.7, bone=bone, color=color)
        self.sphere(r1 * 0.75, knee, seg=10, rings=7, bone=bone, color=color)
        self.sphere(r2 * 1.1, foot, seg=10, rings=7, bone=bone, color=color)
        if spike:
            k, f = Vector(knee), Vector(foot)
            mid = k.lerp(f, 0.45)
            out = Vector((math.copysign(1, k.x), 0, 0.3)).normalized()
            self.cone(r2 * 0.7, mid, mid + out * spike, seg=6, bone=bone, color=color)

    # ---------- 合并 + 骨架 ----------
    def build(self, bones):
        with bpy.context.temp_override(active_object=self.parts[0], selected_editable_objects=self.parts,
                                       selected_objects=self.parts):
            bpy.ops.object.join()
        mesh = self.parts[0]
        mesh.name = mesh.data.name = self.name
        mesh.data.color_attributes.active_color = mesh.data.color_attributes['Col']

        arm = bpy.data.armatures.new(f'{self.name}_rig')
        rig = bpy.data.objects.new(f'{self.name}_rig', arm)
        bpy.context.scene.collection.objects.link(rig)
        bpy.context.view_layer.objects.active = rig
        bpy.ops.object.mode_set(mode='EDIT')
        for name, parent, h, t in bones:
            eb = arm.edit_bones.new(name)
            eb.head, eb.tail = Vector(h), Vector(t)
            eb.roll = 0
            if parent:
                eb.parent = arm.edit_bones[parent]
        bpy.ops.object.mode_set(mode='OBJECT')
        mesh.parent = rig
        mesh.modifiers.new('Armature', 'ARMATURE').object = rig
        self.mesh, self.rig = mesh, rig
        self.rest = {b.name: b.matrix_local.to_quaternion() for b in arm.bones}
        rig.animation_data_create()
        tris = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
        print(f'[{self.name}] verts={len(mesh.data.vertices)} tris={tris} bones={len(arm.bones)}')
        return self

    # ---------- 动画 ----------
    def key(self, frame, pose, loc=(0, 0, 0)):
        """pose：{骨头: (x, y, z)} 用「身体方向」的角度；loc：整只的位移（身体方向）"""
        for pb in self.rig.pose.bones:
            pb.rotation_mode = 'QUATERNION'
            q = Euler(pose.get(pb.name, (0, 0, 0)), 'XYZ').to_quaternion()
            R = self.rest[pb.name]
            pb.rotation_quaternion = R.inverted() @ q @ R
            pb.keyframe_insert('rotation_quaternion', frame=frame)
        rb = self.rig.pose.bones['root']
        rb.location = self.rest['root'].inverted() @ Vector(loc)
        rb.keyframe_insert('location', frame=frame)

    def action(self, name, frames):
        act = bpy.data.actions.new(f'{self.name}|{name}')
        act.use_fake_user = True
        self.rig.animation_data.action = act
        for f in frames:
            self.key(*f)
        return act

    def use(self, name, frame):
        """预览时切换到某个动作的某一帧"""
        act = bpy.data.actions[f'{self.name}|{name}']
        ad = self.rig.animation_data
        ad.action = act
        if hasattr(ad, 'action_slot') and len(getattr(act, 'slots', [])):
            ad.action_slot = act.slots[0]
        bpy.context.scene.frame_set(frame)

    # ---------- 导出 ----------
    def export(self):
        path = os.path.join(MODELS, f'{self.name}.glb')
        bpy.ops.object.select_all(action='DESELECT')
        self.mesh.select_set(True)
        self.rig.select_set(True)
        bpy.context.view_layer.objects.active = self.rig
        opts = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=False,
                    export_animations=True, export_animation_mode='ACTIONS', export_skins=True, export_yup=True,
                    export_vertex_color='MATERIAL', export_cameras=False, export_lights=False)
        bpy.ops.export_scene.gltf(**opts)
        print(f'[{self.name}] exported {os.path.getsize(path) // 1024} KB')
        return path


# ---------- 走路步法 ----------
TRI_A = ('leg1L', 'leg2R', 'leg3L')
TRI_B = ('leg1R', 'leg2L', 'leg3R')


def leg_rot(name, swing, lift):
    """swing>0 往前摆，lift>0 抬起"""
    side = 1 if name.endswith('L') else -1
    return (0, -side * lift, -side * swing)


def gait(p, swing, lift):
    """三脚步法的一只脚：前半段着地往后推，后半段抬起往前送"""
    p %= 1.0
    if p < 0.5:
        return swing * (1 - 4 * p), 0.0
    q = (p - 0.5) / 0.5
    return -swing + 2 * swing * q, lift * math.sin(math.pi * q)


def walk_pose(p, swing, lift):
    pose = {}
    for n in TRI_A:
        pose[n] = leg_rot(n, *gait(p, swing, lift))
    for n in TRI_B:
        pose[n] = leg_rot(n, *gait(p + 0.5, swing, lift))
    return pose


def curl_legs(amount):
    return {f'leg{i}{s}': leg_rot(f'leg{i}{s}', 0, amount) for i in (1, 2, 3) for s in 'LR'}


# =====================================================================
#  预览图（卡通三段光影 + 描边）
# =====================================================================
def preview(objs_meshes, path, size=(700, 700), cam_loc=(3, -7, 3), target=(0, 0, 0.6), lens=50):
    m = body_material()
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
    els.new(0.55).color = (1, 1, 1, 1)
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    emi = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(diff.outputs[0], s2r.inputs[0])
    nt.links.new(s2r.outputs['Color'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], mul.inputs[6])
    nt.links.new(vc.outputs['Color'], mul.inputs[7])
    nt.links.new(mul.outputs[2], emi.inputs['Color'])
    nt.links.new(emi.outputs[0], out.inputs['Surface'])

    ol = bpy.data.materials.new('Outline')
    ol.use_backface_culling = True
    ol.node_tree.nodes.clear()
    o_out = ol.node_tree.nodes.new('ShaderNodeOutputMaterial')
    o_emi = ol.node_tree.nodes.new('ShaderNodeEmission')
    o_emi.inputs['Color'].default_value = (*lin('#3a2414'), 1)
    ol.node_tree.links.new(o_emi.outputs[0], o_out.inputs['Surface'])
    for mesh, t in objs_meshes:
        mesh.data.materials.append(ol)
        sol = mesh.modifiers.new('Outline', 'SOLIDIFY')
        sol.thickness, sol.offset, sol.use_flip_normals, sol.use_rim = t, 1, True, False
        sol.material_offset = len(mesh.data.materials) - 1  # 描边用最后一个材质

    scene = bpy.context.scene
    world = scene.world or bpy.data.worlds.new('W')
    scene.world = world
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

    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
    sun.data.energy = 4.5
    scene.collection.objects.link(sun)
    sun.rotation_euler = Euler((math.radians(45), 0, math.radians(-120)))
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    cam.data.lens = lens
    scene.collection.objects.link(cam)
    cam.location = cam_loc
    cam.rotation_euler = (Vector(target) - Vector(cam_loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    r = scene.render
    r.resolution_x, r.resolution_y = size
    scene.view_settings.view_transform = 'Standard'
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            r.engine = eng
            break
        except TypeError:
            continue
    r.filepath = path
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(path)
    px = np.empty(im.size[0] * im.size[1] * 4, np.float32)
    im.pixels.foreach_get(px)
    arr = px.reshape(im.size[1], im.size[0], 4)
    bpy.data.images.remove(im)
    os.remove(path)
    return arr


def save_sheet(tiles, path):
    sheet = np.concatenate(tiles, axis=1)
    h, w = sheet.shape[:2]
    out = bpy.data.images.new('sheet', w, h, alpha=False)
    out.pixels.foreach_set(sheet.ravel())
    out.filepath_raw = path
    out.file_format = 'PNG'
    out.save()
    print('[preview]', path)
