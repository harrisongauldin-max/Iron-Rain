# Model preview tools (from the retired Model Builder chat, 1 Dec 2026)

Not part of the game and not merged to `main`. These are the headless scripts used to check models without a GPU:
they build the geometry in Node and draw it with a small software rasterizer. They were written for a scratch folder
with a copy of the game's `js/` beside them, so run them from a folder laid out the same way:

    work/
      js/            <- copy of the repo's js/ (cp ../../js/*.js js/), plus node_modules with three r187
      *.mjs *.py     <- these files

- `allmodels.mjs [all|ships|stations|ground|missiles] [factions]` writes `figs.json`;
  `figraster.py out.png kind...` draws kinds from it (env `BIG=1`, `EL`, `AZ2`). Flat shading, no textures; pink marks team colour.
- `bones.mjs` checks that every part of the six rigged figures lands on a bone (groundanim.js `RIG[k].classify`).
- `citydump.mjs` / `setdump.mjs` build a test city per world / per settlement kind; `cityraster.py`, `cityraster2.py`
  (closer view) and `cityraster_tex.py` (with the atlas) draw them. `ovl.mjs` and `grandchk.mjs` check monuments
  against the plots.
- `mapdump.mjs` and `newfig.mjs` check the planet-map pieces and the 17 Nov figure kinds against `BUDGET`.
- `planets.mjs`, `docks.mjs`, `pose.mjs`, `wgsl.mjs`: planet meshes, the dockyards, posed figures, an offline WGSL build.

Paths inside the scripts are relative (`./js/...`). Nothing here has been tidied for reuse.
