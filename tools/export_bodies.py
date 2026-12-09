"""Blender Studio Human Base Meshes v1.4.1 paketindeki gerçekçi gövdeleri web için GLB'ye çevir.

Paket CC0 lisanslıdır.

    blender -b --python tools/export_bodies.py -- <human_base_meshes_bundle.blend> <çıktı klasörü>

UV0 boya dokusu içindir, 24 karoluk UDIM haritası tek karoya paketlenir.
UV1 orijinal UDIM haritasıdır. Kadın ve erkek gövdede aynı olduğu için çizim taşımada kullanılır.
COLOR_0.r mayo maskesidir.
"""
import sys
import bpy

args = sys.argv[sys.argv.index('--') + 1:]
SOURCE, OUT = args[0], args[1]

# Ölçüler metre cinsindendir ve Blender koordinatlarına göredir. z yukarı, -y öndür.
BODIES = {
    "female": dict(obj="GEO-body_female_realistic", top=0.875, crotch=0.756, top_band=(1.112, 1.255, 1.19)),
    "male": dict(obj="GEO-body_male_realistic", top=0.872, crotch=0.752, top_band=None),
}

# Kol, önkol, el ve parmakların yüz kümesi numaraları.
FS_ARMS = {9, 10, 11, 12, 20, 21} | set(range(64, 104))

# Maskeyi sınıra olan işaretli uzaklık olarak sakla: 0,5 + uzaklık / FIELD_RANGE.
# Alanı doğrusal tut ki üçgenler boyunca doğru ara değerlensin ve gölgelendiricideki 0,5 eşiği düzgün kenar versin.
FIELD_RANGE = 0.03


def smoothstep(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def swimwear_value(p, face_sets, cfg):
    if face_sets and face_sets <= FS_ARMS:
        return 0.0
    x, y, z = p
    ax = abs(x)
    back = smoothstep(-0.06, 0.06, y)  # önde 0, arkada 1
    a = min(ax, 0.2)
    cut_front = cfg["crotch"] - 0.004 + (a / 0.17) ** 1.3 * 0.085
    cut_back = cfg["crotch"] - 0.03 + (a / 0.17) ** 1.5 * 0.06
    cut = cut_front * (1 - back) + cut_back * back
    inside = min(cfg["top"] - z, z - cut, 0.25 - ax)
    if cfg["top_band"]:
        low, high_front, high_back = cfg["top_band"]
        # Üst kenarı yanlara doğru alçalt ki koltuk altında kola değmesin.
        high = high_front * (1 - back) + high_back * back - (min(ax, 0.15) / 0.14) ** 2 * 0.055 * (1 - back)
        inside = max(inside, min(z - low, high - z, 0.15 - ax))
    return min(1.0, max(0.0, 0.5 + inside / FIELD_RANGE))


def export_body(key, cfg):
    name = cfg["obj"]
    bpy.ops.wm.open_mainfile(filepath=SOURCE)
    keep = {name, name + ".eye.L", name + ".eye.R"}
    for ob in list(bpy.data.objects):
        if ob.name not in keep:
            bpy.data.objects.remove(ob, do_unlink=True)
    body = bpy.data.objects[name]
    for ob in bpy.data.objects:
        if ob.name not in bpy.context.view_layer.objects:
            bpy.context.scene.collection.objects.link(ob)
        ob.hide_set(False)
        ob.hide_viewport = False
    dx = body.location.x
    for ob in bpy.data.objects:
        if ob.parent is None:
            ob.location.x -= dx
    bpy.context.view_layer.objects.active = body
    for ob in bpy.data.objects:
        ob.select_set(ob == body)

    multires = [m for m in body.modifiers if m.type == 'MULTIRES'][0]
    multires.levels = 1
    bpy.ops.object.modifier_apply(modifier=multires.name)
    for m in list(body.modifiers):
        body.modifiers.remove(m)
    bpy.ops.object.shade_smooth()
    mesh = body.data
    # Paketteki ağ adları gövdeyle eşleşmediği için adları sadeleştir.
    body.name = mesh.name = f"{key}_body"
    for side in ("L", "R"):
        eye = bpy.data.objects[name + ".eye." + side]
        eye.name = eye.data.name = f"{key}_eye_{side}"

    # Orijinal UDIM haritasını ikinci UV kanalına kopyala.
    canonical = mesh.uv_layers.new(name="canonical")
    source_uv = mesh.uv_layers["UVMap"]
    for i, d in enumerate(source_uv.data):
        canonical.data[i].uv = d.uv
    mesh.uv_layers.active = source_uv

    # Mayo maskesini nokta başına hesapla.
    fs_attr = mesh.attributes['.sculpt_face_set']
    vertex_sets = [set() for _ in mesh.vertices]
    for poly in mesh.polygons:
        for vi in poly.vertices:
            vertex_sets[vi].add(fs_attr.data[poly.index].value)
    mw = body.matrix_world
    color = mesh.color_attributes.new(name="swimwear", type='FLOAT_COLOR', domain='POINT')
    for vert in mesh.vertices:
        p = mw @ vert.co
        color.data[vert.index].color = (swimwear_value((p.x, p.y, p.z), vertex_sets[vert.index], cfg), 0, 0, 1)
    mesh.color_attributes.active_color = color

    # UV0'ı tek karoya paketle
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=0.003)
    bpy.ops.object.mode_set(mode='OBJECT')
    print("EXPORT", key, "faces", len(mesh.polygons), "uv", [u.name for u in mesh.uv_layers])

    for ob in bpy.data.objects:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=f"{OUT}/{key}.glb", use_selection=True, export_format='GLB',
        export_yup=True, export_apply=True, export_texcoords=True, export_normals=True,
        export_materials='NONE', export_vertex_color='ACTIVE',
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=14, export_draco_color_quantization=8)
    bpy.ops.wm.save_as_mainfile(filepath=f"{OUT}/{key}_ready.blend")


for key, cfg in BODIES.items():
    export_body(key, cfg)
