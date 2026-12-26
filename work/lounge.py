import bpy,os,sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lounge_layout import build
from math import sin,cos,pi
bpy.ops.wm.read_factory_settings(use_empty=True)
parts={}
label_uv=[]
# Authored in table-plane coordinates. Blender Z is height above cloth.
def mesh(mat,points,faces,bevel=0,smooth=False):
    vs,fs=parts.setdefault((mat,bevel,smooth),([],[]))
    start=len(vs)
    vs.extend((x,-z,h) for x,h,z in points)
    fs.extend(tuple(i+start for i in f) for f in faces)
def block(mat,x,h,z,w,H,d,b=.006):
    mesh(mat,[(x+i*w/2,h+j*H/2,z+k*d/2) for k in (-1,1) for j in (-1,1) for i in (-1,1)],[(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(1,3,7,5),(0,4,6,2)],b)
def turn(mat,x,h,z,profile,n=64):
    vs=[(x+r*cos(a*2*pi/n),h+y,z+r*sin(a*2*pi/n)) for y,r in profile for a in range(n)]
    faces=[(i*n+j,(i+1)*n+j,(i+1)*n+(j+1)%n,i*n+(j+1)%n) for i in range(len(profile)-1) for j in range(n)]
    mesh(mat,vs,faces,0,True)
def ring(m,x,y,z,r,d):
    # Smooth silver beading is only 0.84–1.1 mm thick. Use a small, closed
    # section on the glasses. Stool rails and the other fittings stay dense.
    n,s=(32,5) if m=='silver' and d<.0012 else (48,16)
    points=[(x+(r+d*cos(i*2*pi/s))*cos(j*2*pi/n),y+d*sin(i*2*pi/s),
             z+(r+d*cos(i*2*pi/s))*sin(j*2*pi/n)) for i in range(s) for j in range(n)]
    faces=[(i*n+j,((i+1)%s)*n+j,((i+1)%s)*n+(j+1)%n,i*n+(j+1)%n)
           for i in range(s) for j in range(n)]
    mesh(m,points,faces,0,True)
def shelf_bottle(x,y,z,r,h,shoulder,glass,foil,label,yaw):
    # Keep the silhouette and smooth normals. One shared draw for
    # the whole display. Paper, foil and the pair of fine rings are decals
    # on the same continuous glass surface, with the seam facing the wall.
    sides=16
    profile=[(0,r*.91),(.028,r),(shoulder-.03,r),
             (shoulder+.02,r*.956),(shoulder+.09,.0175),
             (shoulder+.123,.0146),(.88,.014),(.89,.018),(1.,.018)]
    band=2*(('rum','gin','wine','ale').index(glass)+4*('brass','vermilion','ebony').index(foil))
    points=[]
    for t,radius in profile:
        for i in range(sides):
            angle=yaw-pi*.5+i*2*pi/sides
            points.append((x+radius*cos(angle),y+t*h,z+radius*sin(angle)))
    faces=[]
    for j in range(len(profile)-1):
        for i in range(sides):
            k=j*sides+i
            other=j*sides+(i+1)%sides
            faces.append((k,k+sides,other+sides,other))
            for col,row in [(i,j),(i,j+1),(i+1,j+1),(i+1,j)]:
                label_uv.append((band+col/sides,1-(2*label+profile[row][0])))
    faces.append(tuple(range(len(points)-1,len(points)-sides-1,-1)))
    label_uv.extend([(band+.5,-2*label)]*sides)
    mesh('cellar',points,faces,0,True)
build(block, turn, ring, shelf_bottle)
for (name,bevel,smooth),(vs,fs) in parts.items():
    data=bpy.data.meshes.new(name)
    data.from_pydata(vs,[],fs)
    if name=='cellar':
        assert len(label_uv)==len(data.loops)
        uv=data.uv_layers.new(name='Wrap and finish')
        for loop in data.loops:
            uv.data[loop.index].uv=label_uv[loop.index]
    obj=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    data.materials.append(bpy.data.materials.get(name) or bpy.data.materials.new(name))
    if smooth:
        for p in data.polygons:p.use_smooth=True
    if bevel:
        mod=obj.modifiers.new('Edge detail','BEVEL');mod.segments=3;mod.width=bevel;mod.harden_normals=True
if __name__=='__main__':
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('work/Ember Lounge.blend'),compress=True)
    bpy.ops.export_scene.gltf(filepath=os.path.abspath('app/assets/lounge.glb'),export_apply=True,export_yup=True,export_format='GLB')
