"""Diffuse light transport for the timber floor of the playable room."""
import os, bpy, math
bpy.ops.wm.open_mainfile(filepath=os.path.abspath('work/Ember Lounge.blend'))
sc=bpy.context.scene
sc.render.engine='CYCLES'
sc.cycles.device='CPU'
sc.cycles.samples=40
sc.cycles.max_bounces=5
sc.cycles.diffuse_bounces=4
sc.cycles.use_adaptive_sampling=True
sc.cycles.adaptive_threshold=.035
sc.cycles.sample_clamp_indirect=5
sc.render.threads_mode='FIXED'
sc.render.threads=2
sc.world=bpy.data.worlds.new('low key')
sc.world.color=(.035,.025,.021)
for m in bpy.data.materials:
    m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF')
    color={'walnut':(.18,.057,.013),'ebony':(.038,.014,.009),'brass':(.61,.35,.086),'silver':(.48,.5,.52),'oxblood':(.11,.011,.005),'marble':(.052,.034,.022)}.get(m.name,(.24,.18,.08))
    bs.inputs['Base Color'].default_value=(*color,1)
    if m.name in ['brass','silver']:bs.inputs['Metallic'].default_value=.87
    if m.name in ['light','shade']:
        bs.inputs['Emission Color'].default_value=(1,.36,.07,1)
        bs.inputs['Emission Strength'].default_value=4
def wall(x,y,z,w,d,h):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z));o=bpy.context.object
    o.dimensions=(w,d,h)
    o.data.materials.append(bpy.data.materials['walnut'])
for i in [-1,1]:
    wall(4.88*i,0,1,.1,10.12,3.65)
    wall(0,5.10*i,1,10,.1,3.65)
wall(0,0,2.96,10,10.2,.1)
wall(0,0,-.135,1.44,2.70,.24)
def lamp(x,y,z,w,d,p,col=(1,.56,.24)):
    bpy.ops.object.light_add(type='AREA', location=(x,y,z))
    ob=bpy.context.object
    ob.data.shape='RECTANGLE';ob.data.size=w;ob.data.size_y=d
    ob.data.energy=p;ob.data.color=col
lamp(0,0,1.63,.7,2.48,119,(1,.86,.66))
for i in range(-2,3):lamp(i*1.35,3.55,1.153,.425,.32,11)
lamp(0,3.54,.147,6.1,.075,21,(1,.34,.069))
for i in range(-2,3):lamp(i*1.71,-4.37,1.42,.5,.3,8)
for i in [-1,1]:
    for j in range(4):
        lamp(i*3.625,1.84-1.59*j,.146,.16,.19,3)
    lamp(i*3.94,0,1.68,.62,6.25,44,(.265,.49,1) if i>0 else (1,.42,.15))
bpy.ops.mesh.primitive_plane_add(size=10.4,location=(0,0,-.779))
o=bpy.context.object
m=bpy.data.materials.new('bake-target')
o.data.materials.append(m)
m.use_nodes=True
m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.23,.088,.041,1)
im=bpy.data.images.new('floor_indirect',width=1280,height=1280,float_buffer=True)
node=m.node_tree.nodes.new('ShaderNodeTexImage');node.image=im;m.node_tree.nodes.active=node
im.colorspace_settings.name='Non-Color'
bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
sc.render.bake.target='IMAGE_TEXTURES'
sc.render.bake.margin=4
bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},use_clear=True)
im.filepath_raw=os.path.abspath('work/floor.exr')
im.file_format='OPEN_EXR';im.save()
print('CYCLES BAKE FINISHED',flush=True)
