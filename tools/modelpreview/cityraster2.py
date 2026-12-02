import json, math, sys, numpy as np
from PIL import Image, ImageDraw
names = {'luna':'Hyperion (Luna)','mars':'Agea (Mars)','mercury':'Heliopolis (Mercury)','venus':'the Isles (Venus)','earth':'the old lands (Earth)','phobos':'the Hive (Phobos)','deimos':'the Bastion (Deimos)','_ice':'Rim colony'}
def render(w, W=1400, H=900, az=35, el=38, sc=3.3, C0=14*28/2):
    g = json.load(open(f'city_{w}.json'))
    p = np.array(g['p']).reshape(-1, 3, 3); c = np.array(g['c']).reshape(-1, 3, 3)[:, 0]; n = np.array(g['n']).reshape(-1, 3, 3)[:, 0]; e = np.array(g['e']).reshape(-1, 3)[:, 0]
    az, el = math.radians(az), math.radians(el); ca, sa, ce, se = math.cos(az), math.sin(az), math.cos(el), math.sin(el)
    x = p[:, :, 0] - C0 - 8*28; y = p[:, :, 1]; z = p[:, :, 2] - C0 - 4*28
    xr = x*ca - z*sa; zr = x*sa + z*ca; yr = y*ce - zr*se; depth = y*se + zr*ce
    sx = W/2 + xr*sc; sy = H*0.78 - yr*sc
    L = np.array([0.5, 0.8, 0.3]); L /= np.linalg.norm(L)
    sh = np.clip(n @ L, 0, 1)*0.75 + 0.3
    col = np.clip(c * (sh*(1-e) + e*1.6)[:, None], 0, 1)
    img = np.full((H, W, 3), [60, 64, 60], dtype=np.float32); zb = np.full((H, W), -1e9)
    for t in range(len(p)):
        X, Y, D = sx[t], sy[t], depth[t]
        x0, x1 = int(max(0, X.min())), int(min(W-1, X.max())+1); y0, y1 = int(max(0, Y.min())), int(min(H-1, Y.max())+1)
        if x1 <= x0 or y1 <= y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5)
        d = (X[1]-X[0])*(Y[2]-Y[0]) - (X[2]-X[0])*(Y[1]-Y[0])
        if abs(d) < 1e-9: continue
        l1 = ((X[1]-gx)*(Y[2]-gy) - (X[2]-gx)*(Y[1]-gy)) / d
        l2 = ((X[2]-gx)*(Y[0]-gy) - (X[0]-gx)*(Y[2]-gy)) / d
        l3 = 1 - l1 - l2
        m = (l1 >= 0) & (l2 >= 0) & (l3 >= 0)
        if not m.any(): continue
        dz = l1*D[0] + l2*D[1] + l3*D[2]
        sub = zb[y0:y1, x0:x1]; upd = m & (dz > sub)
        sub[upd] = dz[upd]; img[y0:y1, x0:x1][upd] = col[t]*255
    im = Image.fromarray(img.astype(np.uint8)); ImageDraw.Draw(im).text((8, 8), f"{names.get(w, w)} - {round(g['tris']/g['blocks'])} tris/block", fill=(230,230,230))
    return im
for w in sys.argv[1:]: render(w).save(f'city_{w}.png')
