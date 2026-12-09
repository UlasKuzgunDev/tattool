"""Hazırlanmış gövdenin önden, yandan ve arkadan görüntüsünü ve UV düzenini çiz.

    blender -b <gövde_ready.blend> --python tools/render_previews.py -- <çıktı klasörü> <ad> [vertex]

Son argüman vertex ise mayo maskesini nokta renkleriyle göster.
"""
import math
import sys
import bpy
import mathutils

args = sys.argv[sys.argv.index('--') + 1:]
OUT, NAME = args[0], args[1]
SHOW_VERTEX = len(args) > 2 and args[2] == 'vertex'

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'STUDIO'
scene.display.shading.color_type = 'VERTEX' if SHOW_VERTEX else 'SINGLE'
scene.display.shading.single_color = (0.78, 0.62, 0.52)
scene.render.resolution_x = 900
scene.render.resolution_y = 1200

body = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent is None][0]
cam_data = bpy.data.cameras.new("preview")
cam_data.type = 'ORTHO'
cam_data.ortho_scale = body.dimensions.z * 1.15
cam = bpy.data.objects.new("preview", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
center = body.matrix_world @ (sum((mathutils.Vector(b) for b in body.bound_box), mathutils.Vector()) / 8)

for view, angle in [("front", 0), ("side", 90), ("back", 180)]:
    a = math.radians(angle)
    cam.location = center + mathutils.Vector((math.sin(a) * -5, math.cos(a) * -5, 0))
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = f"{OUT}/{NAME}_{view}.png"
    bpy.ops.render.render(write_still=True)

bpy.context.view_layer.objects.active = body
for o in bpy.data.objects:
    o.select_set(o == body)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.export_layout(filepath=f"{OUT}/{NAME}_uv.png", size=(1024, 1024), opacity=0.4, export_all=True)
bpy.ops.object.mode_set(mode='OBJECT')
