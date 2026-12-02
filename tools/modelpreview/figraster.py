# z-buffered figure sheet: each kind from the front-left 3/4 and the side, lit, with team colour on tm
import json, math, sys, numpy as np
from PIL import Image, ImageDraw
d = json.load(open('figs.json')); TEAM = np.array([1.0, .3, .25])
def render(k, W=300, H=420, az=35, el=12):
    g = d[k]; p = np.array(g['p']).reshape(-1,3,3); c = np.array(g['c']).reshape(-1,3,3)[:,0]; n = np.array(g['n']).reshape(-1,3,3)[:,0]
    tm = np.array(g['t']).reshape(-1,3)[:,0]; e = np.array(g['e']).reshape(-1,3)[:,0]
    c = c*(1-tm[:,None]) + c*TEAM*tm[:,None]
    ymin, ymax = p[:,:,1].min(), p[:,:,1].max(); ext = max(ymax-ymin, np.ptp(p[:,:,0]), np.ptp(p[:,:,2])); sc = (H-40)/ext*.9
    az, el = math.radians(az), math.radians(el); ca, sa, ce, se = math.cos(az), math.sin(az), math.cos(el), math.sin(el)
    x = p[:,:,0]; y = p[:,:,1]-(ymin+ymax)/2; z = p[:,:,2]
    xr = x*ca - z*sa; zr = x*sa + z*ca; yr = y*ce - zr*se; depth = y*se + zr*ce
    sx = W/2 + xr*sc; sy = H/2 - yr*sc
    L = np.array([0.4, 0.7, 0.6]); L /= np.linalg.norm(L)
    sh = np.clip(n @ L, 0, 1)*0.7 + 0.3 + np.clip(n[:,1],0,1)*.1
    col = np.clip(c*(sh*(1-e)+e*1.5)[:,None], 0, 1) ** (1/2.2)   # the paints are linear; show them as the screen will
    img = np.full((H,W,3), [52,56,60], dtype=np.float32)/255; zb = np.full((H,W), -1e9)
    for t in range(len(p)):
        X, Y, D = sx[t], sy[t], depth[t]
        x0, x1 = int(max(0, X.min())), int(min(W-1, X.max())+1); y0, y1 = int(max(0, Y.min())), int(min(H-1, Y.max())+1)
        if x1 <= x0 or y1 <= y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1)+.5, np.arange(y0, y1)+.5)
        dd = (X[1]-X[0])*(Y[2]-Y[0]) - (X[2]-X[0])*(Y[1]-Y[0])
        if abs(dd) < 1e-9: continue
        l1 = ((X[1]-gx)*(Y[2]-gy) - (X[2]-gx)*(Y[1]-gy))/dd; l2 = ((X[2]-gx)*(Y[0]-gy) - (X[0]-gx)*(Y[2]-gy))/dd; l3 = 1-l1-l2
        m = (l1>=0)&(l2>=0)&(l3>=0)
        if not m.any(): continue
        dz = l1*D[0]+l2*D[1]+l3*D[2]; sub = zb[y0:y1, x0:x1]; upd = m & (dz > sub); sub[upd] = dz[upd]; img[y0:y1, x0:x1][upd] = col[t]
    im = Image.fromarray((img*255).astype(np.uint8)); ImageDraw.Draw(im).text((6,6), f'{k} {len(p)} tris', fill=(230,230,230)); return im
import os
EL = float(os.environ.get('EL', 12)); AZ2 = float(os.environ.get('AZ2', 90))
BIG = os.environ.get('BIG'); kinds = sys.argv[2:] if len(sys.argv) > 2 else list(d)
if BIG:
    W, H = 600, 900; cols = 2
else:
    W, H = 300, 420; cols = 4
rows = (len(kinds)+cols-1)//cols; sheet = Image.new('RGB', (cols*(2*W+10), rows*(H+10)), (30,30,30))
for i, k in enumerate(kinds):
    sheet.paste(render(k, W, H, az=35, el=EL), ((i%cols)*(2*W+10), (i//cols)*(H+10))); sheet.paste(render(k, W, H, az=AZ2, el=EL if AZ2 != 90 else 12), ((i%cols)*(2*W+10)+W+5, (i//cols)*(H+10)))
sheet.save(sys.argv[1])
