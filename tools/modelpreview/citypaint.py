import json, math, sys
from PIL import Image, ImageDraw

names = {'luna':'Hyperion (Luna)','mars':'Agea (Mars)','mercury':'Heliopolis (Mercury)','venus':'the Isles (Venus)','earth':'the old lands (Earth)','phobos':'the Hive (Phobos)','deimos':'the Bastion (Deimos)','_ice':'Rim colony'}
def render(w, W=1400, H=900):
    g = json.load(open(f'city_{w}.json')); p, c, n, e = g['p'], g['c'], g['n'], g['e']
    img = Image.new('RGB', (W, H), (60, 64, 60)); dr = ImageDraw.Draw(img)
    # camera: looking from +x+z, elevated
    az = math.radians(35); el = math.radians(42)
    ca, sa, ce, se = math.cos(az), math.sin(az), math.cos(el), math.sin(el)
    L = (0.5, 0.8, 0.3); ll = math.sqrt(sum(v*v for v in L)); L = [v/ll for v in L]
    C0 = 14*28/2
    def proj(x, y, z):
        x -= C0; z -= C0
        xr = x*ca - z*sa; zr = x*sa + z*ca
        yr = y*ce - zr*se; depth = y*se + zr*ce
        return (W/2 + xr*2.0, H*0.78 - yr*2.0, depth)
    tris = []
    for t in range(len(p)//9):
        v = [proj(*p[t*9+k*3:t*9+k*3+3]) for k in range(3)]
        nx, ny, nz = n[t*9:t*9+3]
        sh = max(0, nx*L[0]+ny*L[1]+nz*L[2])*0.75+0.3
        em = e[t*3]
        col = [c[t*9+k] for k in range(3)]
        col = [min(255, int(255*(v_*(sh*(1-em)+em*1.6)))) for v_ in col]
        tris.append((sum(q[2] for q in v)/3, [(q[0], q[1]) for q in v], tuple(col)))
    tris.sort(key=lambda t: -t[0])
    for _, pts, col in tris: dr.polygon(pts, fill=col)
    dr.text((8, 8), f"{names[w]} - {round(g['tris']/g['blocks'])} tris/block", fill=(230,230,230))
    return img
for w in sys.argv[1:]: render(w).save(f'city_{w}.png')
