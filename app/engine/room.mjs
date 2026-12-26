import { furniture, place } from './instances.mjs'
import layout from './lounge.json' with { type:'json' }
import { Mesh, finish, oak, hide, plaster, brass, black, ivory, lamp, art, circle, norm } from './mesh.mjs'

const { PI, sin, cos, max } = Math
const wood = oak(0x64311b), dark = oak(0x321b14)
const floor = finish(0x70472f,.36,0,4,.69)
const wall = plaster(0x33403b,.47,.81)
const fittings = {
  walnut:wood, ebony:dark, brass, oxblood:hide(0x5c231c,1.2,.56),
  shade:lamp(0xffc476,4), light:lamp(0xffae49,3),
  mirror:finish(0x744932,.32,.77), marble:plaster(0x322925,.33,.14),
  crystal:finish(0xfbfaff,.078,.28), ice:finish(0xdfebf5,.13,.34),
  silver:finish(0xeadcd0,.19,.9), scotch:finish(0xc56116,.11,.27), charcoal:black
}

// Fixed silhouette. Keep the original 16-sided body, use twelve on the
// narrow neck and join rings by angular order without cracks or T-junctions.
export const bottleProfile=[
  [0,.91,16],[.028,1,16],[.59,1,16],[.64,.956,16],[.71,.4375,12],
  [.743,.365,12],[.88,.35,12],[.89,.45,12],[.99,.45,12],[1,.425,12]
]
function bottle(mesh) {
  let start=0
  for(const [row,[h,r,n]] of bottleProfile.entries()){
    const [lo,inner,m]=bottleProfile[row-1]||bottleProfile[0]
    const [hi,outer]=bottleProfile[row+1]||[1,0]
    const [radial,y]=norm(hi-lo,inner-outer,0)
    const ring=mesh.count, points=circle(n)
    for(let i=0;i<=n;i++) {
      const [x,z]=points[i%n]
      mesh.vertex(ivory,r*x,h,r*z,radial*x,y,radial*z,i/n,h)
    }
    if(row) {
      let a=0,b=0
      while(a<m||b<n) {
        if((a+1)*n<(b+1)*m){
          mesh.tri(start+a,ring+b,start+a+1)
          a++
        }else{
          mesh.tri(start+a,ring+b,ring+b+1)
          b++
        }
      }
    }
    start=ring
  }
  const lid=mesh.vertex(ivory,0,1,0,0,1,0,.5,1)
  for(let i=start;i<lid-1;i++)mesh.tri(i,lid,i+1)
}

function backBar(shell, glass, cellar) {
  bottle(cellar)
  for (const [name,x,y,z,w,h,d,r=.006] of layout.box) {
    shell.box(fittings[name],x,y,z,w,h,d,r,r>.022?3:1)
  }
  for (const [name,x,y,z,path,n=64] of layout.turn) {
    const m=fittings[name], target=name==='crystal'?glass:shell
    const radius=max(...path.map(p=>p[1]))
    const sides=radius<.009?10:radius<.02?16:radius<.08?32:n
    if(path.length===4 && path[0][1]===0 && path[3][1]===0)
      target.cylinder(m,x,y,z,path[1][1],path[2][0],path[2][1],sides)
    else target.turn(m,x,y,z,path,sides)
  }
  for(const [name,x,y,z,r,d] of layout.ring) {
    shell.ring(fittings[name],x,y,z,r,d,r<.07?24:48,d<.0012?5:8)
  }
  for(const [x,y,z,r,h,neck,tint,foil,label,yaw] of layout.bottle) {
    const glass=['rum','gin','wine','ale'].indexOf(tint)
    const seal=['brass','vermilion','ebony'].indexOf(foil)
    const m=finish(0xffffff,1,0,glass+seal*4,1,label)
    place(cellar,x,y,z,cos(yaw-PI/2),r,h,neck,sin(yaw-PI/2),m)
  }
}

export function buildRoom() {
  const shell=furniture(), cellar=new Mesh(147), glass=furniture()
  const boards=new Mesh(), paper=new Mesh(), halos=[], shadows=[]
  backBar(shell,glass,cellar)
  function glow(x,y,z,s,c=0xff9b40,strength=.56) {
    halos.push(x,y,z,s,((c>>16)/255)**2.2,(((c>>8)&255)/255)**2.2,((c&255)/255)**2.2,strength)
  }

  // Grooves in the floor use a continuous profile, including the short mitred ends.
  shell.box(dark,0,-.82,0,10,.042,10.6)
  for(const [size,height,slope] of [[0,-.795,1],[0,-.782,.87],[.002,-.78,0]]) {
    for(const [a,b] of [[-1,1],[1,1],[1,-1],[-1,-1]])
      boards.vertex(floor,a*(1.329-size),height,b*(.086-size),slope*a*.7071,Math.sqrt(1-slope*slope),slope*b*.7071)
  }
  boards.quad(8,9,10,11)
  for(let row=0;row<=4;row+=4)
    for(let v=0;v<4;v++) {
      const u=row+(v+1)%4
      boards.quad(row+v,u,u+4,row+v+4)
    }
  for(let i=0;i<60;i++)
    for(let j=-2;j<=2;j++)
      place(boards,j*2.66+(i%3)*.75,0,i*.174-5.06,0,1,1,1,0,floor)
  shell.box(wall,0,2,5.04,10,5.65,.16)
  shell.box(wall,0,2,-5.11,10,5.65,.16)
  // The ceiling is visible from below only. The high camera can look
  // straight through its back, while reflections still see the plaster.
  const ceiling=new Mesh(4)
  ceiling.plane(ivory,0,0,0,[10,0,0],[0,0,10.2])
  place(ceiling,0,2.85,0,0,1,1,1,0,plaster(0x36251b,.32,.91))
  shell.models.set('ceiling',ceiling)
  for(const a of [-1,1]){
    shell.box(wall,a*4.9,2,0,.19,5.7,10.2)
    shell.box(dark,a*4.79,-.07,0,.12,1.42,10)
    for(const y of [.65,.72,2.45,2.63]){
      shell.box(wood,a*4.78,y,0,.16,.088,10)
      shell.box(wood,0,y,a*4.94,9.7,.088,.16)
    }
    for(let i=-2;i<=2;i++){
      const z=i*1.82, p=z+.91
      shell.box(dark,a*4.73,1.58,z,.19,1.9,.142,.012)
      shell.box(brass,a*4.625,1.58,z,.024,1.73,.018)
      if(i===2)continue
      if(a===1) {
        shell.box(black,4.776,1.581,p,.066,1.55,1.52)
        paper.plane(art(3),4.735,1.582,p,[0,0,1.45],[0,1.48,0])
        for(let j=0;j<25;j++)shell.box(dark,4.692,.855+j*.061,p,.084,.027,1.5)
        shell.box(black,4.669,1.58,p,.067,1.55,.042)
      } else {
        shell.box(dark,-4.74,1.57,p,.12,1.34,1.04,.02,2)
        shell.box(brass,-4.664,1.57,p,.041,1.245,.94,.01,2)
        paper.plane(art((i+2)%3,0xb09a81),-4.64,1.57,p,[0,0,-.906],[0,1.206,0])
      }
    }
    for(let i=-1;i<=1;i++){
      const z=i*1.82
      shell.cylinder(brass,a*4.53,1.145,z,.053,.57)
      shell.cylinder(fittings.shade,a*4.53,1.311,z,.061,.338)
      glow(a*4.45,1.48,z,1.7)
    }
    for(let i=0;i<4;i++)glow(a*3.625,.112,-1.84+i*1.59,.67)
  }
  for(let i=-5;i<=5;i++){
    const x=i*.86
    shell.box(dark,x,.79,4.824,.1,3.44,.154,.014)
    shell.box(wood,x,-.071,4.867,.836,1.36,.121,.018)
    if(i%2===0 && i!==0) {
      shell.cylinder(brass,x,1.059,4.636,.066,.442)
      shell.cylinder(fittings.shade,x,1.1275,4.636,.072,.305)
      glow(x,1.28,4.51,1.6)
    }
  }
  for(let i=-2;i<=2;i++){
    glow(i*1.35,1.245,-3.62,2.01)
    glow(i*1.35,1.239,-3.632,.72,0xffbf7f,.36)
  }
  for(let i=-3;i<=3;i++){
    shadows.push(i*.88,-.777,-3,1.06,1.1,.9,0,0)
    for(let j=0;j<3;j++)glow(i*1.055,.61+j*.5,-4.41,1.33,0xff831d,.42)
  }
  for(let i=-4;i<=4;i++) {
    const x=2.15+i*.068
    shell.cylinder(wood,x,-.78,4.52,.016,1.43,.006,24)
    shell.cylinder(ivory,x,.035,4.52,.009,.61,.005,24)
  }
  for(const y of [-.717,.406])shell.box(dark,2.15,y,4.54,.87,.084,.217,.013)
  paper.plane(art(4,0xffe2ad),0,1.51,4.71,[-3.63,0,0],[0,.91,0])
  const overhead=new Mesh()
  for(const z of [-.81,0,.81]){
    overhead.box(lamp(0xfff6e6,6),0,1.29,z,.49,.033,.74)
    for(const side of [-1,1])
      overhead.box(lamp(0xfff9ed,4),side*.314,1.287,z,.044,.035,.74)
  }
  overhead.box(finish(0x10584a),0,-.043,0,1.54,.04,2.9)
  return {shell:[...shell.models.values()],boards,paper,glass:[...glass.models.values()],cellar,halos,shadows,overhead,bottles:layout.bottle.length}
}
