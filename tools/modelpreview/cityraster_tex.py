# software preview of the textured city: same triplanar atlas lookup as cityMaterial, albedo + emissive, sun + sky light, normal map
import json, math, sys, numpy as np
from PIL import Image, ImageDraw
TILE = [(10,10),(4,4),(12,12.6),(6,6),(10,10),(6,6)]; CELL=544; G=16; TEX=512; AW=1632; AH=1088
WIN = {'luna':'#ffd9a0','mars':'#ffd9a0','mercury':'#ffd9a0','venus':'#ffe3b0','phobos':'#ff3a24','deimos':'#c8d8e0','earth':'#fff0cc','_ice':'#cfe8ff'}
def load(w):
    A = np.array(Image.open(f'/home/claude/iron-rain/textures/city/{w}_a.png').convert('RGB')).astype(np.float32)/255
    Nm = np.array(Image.open(f'/home/claude/iron-rain/textures/city/{w}_n.png').convert('RGB')).astype(np.float32)/255*2-1
    E = np.array(Image.open(f'/home/claude/iron-rain/textures/city/{w}_e.png').convert('L').resize((AW,AH))).astype(np.float32)/255
    return A, Nm, E
def sample(img, role, u, v):   # u,v tiled coords (any float); returns pixels. flipY: v up = image row decreasing
    cx = role % 3; cy = role // 3
    px = (cx*CELL + G + (u % 1.0)*TEX).astype(int) % AW
    py = (AH - 1 - (cy*CELL + G + (v % 1.0)*TEX)).astype(int) % AH    # atlas row 0 is the top; v=0 at the bottom of the cell
    py = (cy*CELL + G + ((1 - (v % 1.0)) * TEX)).astype(int) % AH   # row cy of the atlas, v up
    return img[py, px]
def render(w, W=1400, H=900, az=35, el=42, sc=2.0, C0=None, zoom=None):
    g = json.load(open(f'city_{w}.json')); A, Nm, E = load(w); winc = np.array([int(WIN[w][i:i+2],16) for i in (1,3,5)])/255
    p = np.array(g['p']).reshape(-1,3,3); C0 = (p[:,:,0].min()+p[:,:,0].max())/2 if C0 is None else C0; C2 = (p[:,:,2].min()+p[:,:,2].max())/2
    if zoom: cx0, cz0, sc = zoom; C0 += cx0; C2 += cz0
    c = np.array(g['c']).reshape(-1,3,3)[:,0]; n = np.array(g['n']).reshape(-1,3,3)[:,0]; e = np.array(g['e']).reshape(-1,3)[:,0]; role = np.array(g['r']).reshape(-1,3)[:,0].astype(int)
    az, el = math.radians(az), math.radians(el); ca, sa, ce, se = math.cos(az), math.sin(az), math.cos(el), math.sin(el)
    x = p[:,:,0]-C0; y = p[:,:,1]; z = p[:,:,2]-C2
    xr = x*ca - z*sa; zr = x*sa + z*ca; yr = y*ce - zr*se; depth = y*se + zr*ce
    sx = W/2 + xr*sc; sy = H*0.78 - yr*sc
    L = np.array([0.5, 0.8, 0.3]); L /= np.linalg.norm(L)
    img = np.full((H,W,3), [58,62,58], dtype=np.float32)/255; zb = np.full((H,W), -1e9)
    # buffers for deferred shading: world pos, normal, role, paint, em
    P = np.zeros((H,W,3)); NN = np.zeros((H,W,3)); R = np.full((H,W), -1); C = np.zeros((H,W,3)); EM = np.zeros((H,W))
    for t in range(len(p)):
        X, Y, D = sx[t], sy[t], depth[t]
        x0, x1 = int(max(0, X.min())), int(min(W-1, X.max())+1); y0, y1 = int(max(0, Y.min())), int(min(H-1, Y.max())+1)
        if x1 <= x0 or y1 <= y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1)+.5, np.arange(y0, y1)+.5)
        d = (X[1]-X[0])*(Y[2]-Y[0]) - (X[2]-X[0])*(Y[1]-Y[0])
        if abs(d) < 1e-9: continue
        l1 = ((X[1]-gx)*(Y[2]-gy) - (X[2]-gx)*(Y[1]-gy))/d; l2 = ((X[2]-gx)*(Y[0]-gy) - (X[0]-gx)*(Y[2]-gy))/d; l3 = 1-l1-l2
        m = (l1>=0)&(l2>=0)&(l3>=0)
        if not m.any(): continue
        dz = l1*D[0]+l2*D[1]+l3*D[2]; sub = zb[y0:y1, x0:x1]; upd = m & (dz > sub); sub[upd] = dz[upd]
        wp = l1[...,None]*p[t,0] + l2[...,None]*p[t,1] + l3[...,None]*p[t,2]
        P[y0:y1, x0:x1][upd] = wp[upd]; NN[y0:y1, x0:x1][upd] = n[t]; R[y0:y1, x0:x1][upd] = role[t]; C[y0:y1, x0:x1][upd] = c[t]; EM[y0:y1, x0:x1][upd] = e[t]
    hit = R >= 0; idx = np.where(hit)
    pp = P[idx]; nn = NN[idx]; rr = R[idx]; cc = C[idx]; em = EM[idx]
    an = np.abs(nn); w0 = an**8; wgt = w0 / w0.sum(1, keepdims=True)
    roof = np.where(rr == 4, 4, 5)
    def tile(r): return np.array([TILE[k] for k in r])
    tv = tile(rr); th = tile(roof)
    ax = sample(A, rr, pp[:,2]/tv[:,0], pp[:,1]/tv[:,1]); az_ = sample(A, rr, pp[:,0]/tv[:,0], pp[:,1]/tv[:,1]); ay = sample(A, roof, pp[:,0]/th[:,0], pp[:,2]/th[:,1])
    ex = sample(E, rr, pp[:,2]/tv[:,0], pp[:,1]/tv[:,1]); ez = sample(E, rr, pp[:,0]/tv[:,0], pp[:,1]/tv[:,1]); ey = sample(E, roof, pp[:,0]/th[:,0], pp[:,2]/th[:,1])
    nx_ = sample(Nm, rr, pp[:,2]/tv[:,0], pp[:,1]/tv[:,1]); nz_ = sample(Nm, rr, pp[:,0]/tv[:,0], pp[:,1]/tv[:,1]); ny_ = sample(Nm, roof, pp[:,0]/th[:,0], pp[:,2]/th[:,1])
    alb = ax*wgt[:,0:1] + az_*wgt[:,2:3] + ay*wgt[:,1:2]; emi = ex*wgt[:,0] + ez*wgt[:,2] + ey*wgt[:,1]
    sgn = np.sign(nn); 
    Nx = np.stack([sgn[:,0]*nx_[:,2], nx_[:,1], nx_[:,0]*sgn[:,0]],1); Nz = np.stack([nz_[:,0]*sgn[:,2], nz_[:,1], sgn[:,2]*nz_[:,2]],1); Ny = np.stack([ny_[:,0], sgn[:,1]*ny_[:,2], ny_[:,1]],1)
    Nw = Nx*wgt[:,0:1] + Nz*wgt[:,2:3] + Ny*wgt[:,1:2]; Nw /= np.linalg.norm(Nw, axis=1, keepdims=True)
    tone = np.clip(cc.mean(1)/.5, .8, 1.15)
    sun = np.clip(Nw @ L, 0, 1); sky = .35 + .25*np.clip(Nw[:,1], 0, 1)
    colr = alb*tone[:,None]*(sun*.8 + sky)[:,None] + cc*em[:,None]*1.6 + winc*emi[:,None]*.9
    img[idx] = np.clip(colr, 0, 1)
    im = Image.fromarray((img*255).astype(np.uint8)); ImageDraw.Draw(im).text((8,8), f'{w}  textured preview', fill=(230,230,230))
    return im
import ast
args = sys.argv[1:]; zoom = ast.literal_eval(args.pop()) if args and args[-1].startswith('(') else None
for w in args: render(w, zoom=zoom).save(f'tex_{w}.png')
