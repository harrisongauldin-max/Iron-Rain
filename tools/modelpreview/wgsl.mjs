// builds the WGSL of cityMaterial offline through WGSLNodeBuilder, to catch TSL mistakes before a GPU sees them
globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.document = { createElementNS: () => ({ style: {}, getContext: () => null, addEventListener() {} }), createElement: () => ({ style: {}, getContext: () => null, addEventListener() {} }) };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', gpu: undefined }, configurable: true });
const T = await import('three/webgpu');
const { cityMaterial, cityGeo } = await import('./js/groundmodels.js');
const canvas = { style: {}, width: 8, height: 8, addEventListener() {}, getContext: () => null, setAttribute() {} };
const renderer = new T.WebGPURenderer({ canvas, forceWebGL: false }); renderer.hasFeature = () => true; renderer._bindings = undefined; renderer.backend.isWebGPUBackend = true;
const scene = new T.Scene(); const geo = cityGeo([{ i: 1, j: 1, h: 30 }], 25, () => 0, null, process.argv[2] || 'mercury');
const mesh = new T.Mesh(geo, cityMaterial(process.argv[2] || 'mercury')); scene.add(mesh);
const cam = new T.PerspectiveCamera(); const light = new T.DirectionalLight(); scene.add(light);
const nodes = renderer._nodes || null;
const b = new T.WGSLNodeBuilder(mesh, renderer);
b.scene = scene; b.material = mesh.material; b.camera = cam; b.context.material = mesh.material;
b.lightsNode = renderer.library ? null : null; b.environmentNode = null; b.fogNode = null; b.clippingContext = null;
try { b.build(); console.log('OK vertex', b.vertexShader.length, 'fragment', b.fragmentShader.length); console.log(b.fragmentShader.split('\n').filter(l => /textureSampleLevel|fract|log2/.test(l)).slice(0, 6).join('\n')); }
catch (e) { console.log('BUILD ERROR', e.stack.split('\n').slice(0, 6).join('\n')); }
