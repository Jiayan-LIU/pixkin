# Usage: python3 scripts/hd-pets.py src/hd-pets.js
# HD pixel pet generator: draw fills with primitives, then auto shade + outline.
import json, math, sys
N=32
PAL={
 'K':'#1d1a17', # outline
 'k':'#050505', # pupils
 'w':'#FFFFFF', # eye highlight
 'c':'#F4F1EA','C':'#D8D2C5','e':'#FFFDF8',   # cream / shade / light
 'g':'#A19D94','G':'#86827A','h':'#BDB9B0',   # light grey
 'd':'#55524C','D':'#403D38','f':'#6E6A63',   # dark grey
 'o':'#E87D4D','O':'#C4602F','l':'#F4A77D',   # orange
 'r':'#E5484D','R':'#B9333A','s':'#F07A7E',   # red
 'n':'#62C488','N':'#449C66','m':'#8AD8A6',   # green
 'b':'#8A5A3B','B':'#6B432B','u':'#A8744F',   # wood
 'p':'#F2A08C',
 'y':'#F7D6BC','Y':'#E3B898','z':'#FCE8D8',  # skin                               # cheek
}
SHADE={'y':'Y','c':'C','g':'G','d':'D','o':'O','r':'R','n':'N','b':'B'}
LIGHT={'y':'z','c':'e','g':'h','d':'f','o':'l','r':'s','n':'m','b':'u'}
def grid(): return [['.']*N for _ in range(N)]
def put(g,x,y,c):
  if 0<=x<N and 0<=y<N: g[y][x]=c
def ell(g,cx,cy,rx,ry,c):
  for y in range(N):
    for x in range(N):
      if ((x+.5-cx)/rx)**2+((y+.5-cy)/ry)**2<=1: g[y][x]=c
def rect(g,x0,y0,x1,y1,c):
  for y in range(y0,y1+1):
    for x in range(x0,x1+1): put(g,x,y,c)
def poly(g,pts,c):
  for y in range(N):
    for x in range(N):
      px,py=x+.5,y+.5; ins=False; j=len(pts)-1
      for i in range(len(pts)):
        xi,yi=pts[i]; xj,yj=pts[j]
        if (yi>py)!=(yj>py) and px<(xj-xi)*(py-yi)/(yj-yi)+xi: ins=not ins
        j=i
      if ins: g[y][x]=c
def shade(g):
  # per material region: pixels whose lower-right is a different material -> shade; upper-left edge -> light
  out=[r[:] for r in g]
  for y in range(N):
    for x in range(N):
      c=g[y][x]
      if c in SHADE:
        def other(dx,dy):
          xx,yy=x+dx,y+dy
          return not(0<=xx<N and 0<=yy<N) or g[yy][xx]!=c
        if other(1,1) and other(2,2) or other(1,0) and other(0,1): out[y][x]=SHADE[c]
        elif other(-1,0) and other(0,-1) or (other(-1,-1) and other(0,-1)): out[y][x]=LIGHT[c]
  return out
def outline(g):
  out=[r[:] for r in g]
  for y in range(N):
    for x in range(N):
      if g[y][x]=='.':
        for dx,dy in ((1,0),(-1,0),(0,1),(0,-1)):
          xx,yy=x+dx,y+dy
          if 0<=xx<N and 0<=yy<N and g[yy][xx] not in '.K': out[y][x]='K'; break
  return out
def finish(g,details):
  g=shade(g)
  for f in details: f(g)
  return [''.join(r) for r in outline(g)]
def eye(g,x,y,mode):
  # 2x3 eye; mode open/closed/happy
  if mode=='open':
    rect(g,x,y,x+1,y+2,'k'); put(g,x,y,'w')
  elif mode=='closed':
    rect(g,x,y+2,x+1,y+2,'k')
  else: # happy ^
    put(g,x,y+2,'k'); put(g,x+1,y+1,'k'); put(g,x+2,y+2,'k')
def shift(rows,dy):
  e='.'*N
  if dy<0: return rows[-dy:]+[e]*(-dy)
  if dy>0: return [e]*dy+rows[:-dy]
  return rows

# ---------------- penguin ----------------
def penguin(eyes='open',step=0):
  g=grid()
  # flippers
  fl=-1 if step==1 else (1 if step==2 else 0)
  ell(g,6,19+fl,2.2,5,'d'); ell(g,26,19-fl,2.2,5,'d')
  ell(g,16,17,10,12,'d')           # body
  ell(g,16,21,7,8,'c')             # belly
  ell(g,12.5,14,4,4,'c'); ell(g,19.5,14,4,4,'c')  # face mask
  # feet
  lf=-1 if step==1 else 0; rf=-1 if step==2 else 0
  rect(g,9,29+lf,14,30+lf,'o'); rect(g,18,29+rf,23,30+rf,'o')
  det=[]
  def d(g):
    for x,y in ((11,12),(19,12)):
      eye(g,x,y,eyes)
    rect(g,15,16,17,16,'o'); put(g,16,17,'O')       # beak
    rect(g,9,16,10,16,'p'); rect(g,22,16,23,16,'p') # cheeks
  det.append(d)
  return finish(g,det)

# ---------------- bat ----------------
def bat(eyes='open',step=0):
  g=grid()
  up=step==1
  # wings: membrane polygons
  if up:
    L=[(11,16),(3,8),(1,13),(2,17),(5,16),(6,20),(9,19),(11,22)]
  else:
    L=[(11,15),(2,16),(1,21),(3,24),(5,22),(7,25),(9,23),(11,24)]
  R=[(N-x,y) for x,y in L]
  poly(g,L,'g'); poly(g,R,'g')
  # ears
  poly(g,[(10,14),(10,6),(15,11)],'d'); poly(g,[(22,14),(22,6),(17,11)],'d')
  ell(g,16,18,7,8,'d')  # body/head
  ell(g,16,22,4,4,'C')  # tummy fur
  # feet
  rect(g,12,27,13,28,'d'); rect(g,18,27,19,28,'d')
  def d(g):
    # wing bones
    for x,y in (L if True else []): pass
    put(g,11,8,'p'); put(g,20,8,'p')  # inner ear
    put(g,11,9,'p'); put(g,20,9,'p')
    # big cream eyes
    for x in (11,18):
      rect(g,x,14,x+2,17,'c')
      if eyes=='open': rect(g,x+1,15,x+2,17,'k'); put(g,x+1,15,'w')
      elif eyes=='closed': rect(g,x,17,x+2,17,'k'); rect(g,x,14,x+2,16,'d')
      else: rect(g,x,14,x+2,17,'d'); put(g,x,17,'k'); put(g,x+1,16,'k'); put(g,x+2,17,'k')
    # fangs + mouth
    put(g,15,19,'k'); put(g,16,19,'k'); put(g,14,20,'c'); put(g,17,20,'c')
  return finish(g,[d])

# ---------------- pirate ----------------
def pirate(eyes='open',step=0):
  g=grid()
  # legs
  ll=-1 if step==1 else 0; rl=-1 if step==2 else 0
  rect(g,11,26+ll,14,30+ll,'d')           # left leg (pants)
  rect(g,11,30+ll,14,30+ll,'D')
  rect(g,18,26+rl,19,30+rl,'b')           # peg leg
  # torso striped shirt
  rect(g,9,19,22,26,'c')
  for y in (20,22,24,26): rect(g,9,y,22,y,'r')
  # arms
  arm=1 if step else 0
  rect(g,6,20,8,24,'c'); rect(g,6,21,8,21,'r'); rect(g,6,23,8,23,'r')
  rect(g,6,25,8,26,'y')                   # hand
  rect(g,23,20,25,23,'c'); rect(g,23,21,25,21,'r')
  # head
  rect(g,9,10,22,18,'y'); rect(g,10,9,21,18,'y')
  # hat
  poly(g,[(4,10),(28,10),(24,6),(20,3),(12,3),(8,6)],'d')
  rect(g,3,9,28,10,'d')
  def d(g):
    # skull mark on hat
    rect(g,15,5,16,6,'c'); put(g,15,6,'k')
    # hat band
    rect(g,8,8,23,8,'o')
    # eye patch + strap
    for x in range(9,23): put(g,x,12,'k') if x not in (19,20) else None
    rect(g,18,12,21,15,'k')
    eye(g,12,13,eyes)
    # mouth
    if eyes=='happy': rect(g,14,16,17,16,'k'); put(g,13,15,'k'); put(g,18,15,'k')
    else: rect(g,14,16,16,16,'k')
    # cheek
    rect(g,10,15,11,15,'p')
    # hook
    rect(g,24,24,24,26,'g'); put(g,25,27,'g'); put(g,26,27,'g'); put(g,27,26,'g'); put(g,27,25,'G')
    rect(g,23,23,25,23,'G')  # cuff
    # belt
    rect(g,9,25,22,25,'B'); put(g,15,25,'o'); put(g,16,25,'o')
  return finish(g,[d])

# ---------------- fish (goldfish, swims) ----------------
def fish(eyes='open',step=0):
  g=grid()
  t=2 if step==1 else (-2 if step==2 else 0)
  poly(g,[(20,17),(29,10+t//2),(27,17),(29,24-t//2)],'o')   # tail
  poly(g,[(10,11),(14,6),(18,8),(17,11)],'o')               # top fin
  ell(g,13,17,10,7,'o')                                     # body
  poly(g,[(12,22),(16,27),(17,22)],'o')                     # bottom fin
  def d(g):
    # belly light
    for x in range(7,18): put(g,x,21,'l')
    # scales
    for x,y in ((14,15),(17,16),(15,18),(18,19),(12,19)): put(g,x,y,'O')
    # eye
    rect(g,7,14,9,16,'c')
    if eyes=='open': rect(g,8,14,9,16,'k'); put(g,8,14,'w')
    elif eyes=='closed': rect(g,7,16,9,16,'k')
    else: put(g,7,16,'k'); put(g,8,15,'k'); put(g,9,16,'k')
    # mouth
    put(g,4,18,'k'); put(g,5,18,'k')
    # cheek
    put(g,8,18,'p'); put(g,9,18,'p')
    # tail stripes
    for y in range(13,22,3): put(g,25,y,'O')
  return finish(g,[d])

PETS=[('bat','蝙蝠',bat),('penguin','企鹅',penguin),('pirate','海盗',pirate),('fish','鱼',fish)]
out=[]
for pid,name,fn in PETS:
  out.append({'id':pid,'name':name,'frames':{
    'idle':fn('open',0),'blink':fn('closed',0),'happy':fn('happy',0),
    'walk':[fn('open',1),fn('open',2)], 'sleep':fn('closed',0)},
    'floats': pid=='fish'})
js='''// Pixkin HD pixel pets — the desktop style of the same characters as the analogg mono pets.
// 32×32 cells, one letter = one cell, '.' = transparent. Generated by scripts/hd-pets.py.
export const HD_PALETTE = %s;
export const HD_PETS = %s;
'''%(json.dumps(PAL,indent=0),json.dumps(out,ensure_ascii=False))
open(sys.argv[1],'w').write(js)
for p in out:
  print(p['id']); print('\n'.join(p['frames']['idle']))
