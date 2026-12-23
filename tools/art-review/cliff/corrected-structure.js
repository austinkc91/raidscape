'use strict';
// Corrected cliff_wall structure gate: candidate (4ece70d2…) vs ORIGINAL baseline (a0add66f…).
// Usage: node corrected-structure.js CAND_GLB BASE_GLB CAND_ATLAS CAND_NRM BASE_ATLAS BASE_NRM WT_ROOT BASE_MOUNT_DIR| -
// WT_ROOT '-' skips the worktree byte-identity check (used by negative substitutions).
const fs = require('fs'), crypto = require('crypto');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const CAND_SHA = '4ece70d28c8a3455d6c7142d7a888b0b82822b5e8955b16fc825092e8bfdffa6';
const BASE_SHA = 'a0add66fd0074b9f853ddb903974e474410a029d566d86af092ae7b8989dd819';
const CAND_ATLAS_SHA = 'dd1b907d88cd69b2a0732a20b1b73e65427dd6ae3c74299f1848d850cf07fab7';
const CAND_NRM_SHA = 'f70df5d3c65d250dbd33a32c29c3be1944a5d59131513f95dcf5383660ef68bf';
const BASE_ATLAS_SHA = 'eae41d556784a4d69f55f94b80d876ef1c89149d34d9f414a350f4e1dc6b1ebd';
const BASE_NRM_SHA = '5727754ef1b3ec6968f4b3767a17842c966085fd06e834ac58baf4453eb93f3b';
const TRIS = 3352, VERTS = 3733;
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };
function parseGlb(file) {
  const b = fs.readFileSync(file);
  ok(b.readUInt32LE(0) === 0x46546c67, 'not GLB magic: ' + file);
  ok(b.readUInt32LE(4) === 2, 'not GLB v2');
  let off = 12, json = null, bin = null;
  while (off < b.length) {
    const len = b.readUInt32LE(off), type = b.readUInt32LE(off + 4);
    const chunk = b.slice(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  ok(json && bin, 'GLB JSON/BIN chunk missing: ' + file);
  return { b, json, bin };
}
function accessor(g, idx) {
  const a = g.json.accessors[idx], bv = g.bin;
  const base = g.json.bufferViews[a.bufferView].byteOffset + (a.byteOffset || 0);
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const buf = bv.slice(base, base + a.count * n * (a.componentType === 5123 ? 2 : 4));
  const Ctor = a.componentType === 5126 ? Float32Array : a.componentType === 5123 ? Uint16Array : Uint32Array;
  return { a, n, data: new Ctor(buf.buffer, buf.byteOffset, a.count * n), bytes: buf };
}
function meshOf(g) {
  const node = g.json.nodes.find(n => n.mesh !== undefined);
  ok(node && node.name === 'RS_cliff_wall', 'hierarchy node not RS_cliff_wall');
  const prim = g.json.meshes[0].primitives[0];
  ok(g.json.meshes.length === 1 && g.json.meshes[0].primitives.length === 1, 'expected single primitive');
  return { prim, mat: g.json.materials[prim.material] };
}
const [candGlb, baseGlb, candAtlas, candNrm, baseAtlas, baseNrm, wtRoot, baseMount] = process.argv.slice(2);
const C = parseGlb(candGlb), B = parseGlb(baseGlb);
ok(sha(C.b) === CAND_SHA, 'candidate sha != 4ece70d2 (got ' + sha(C.b) + ')');
ok(sha(B.b) === BASE_SHA, 'baseline sha != a0add66f (got ' + sha(B.b) + ')');
const cm = meshOf(C), bm = meshOf(B);
const cp = accessor(C, cm.prim.attributes.POSITION), bp = accessor(B, bm.prim.attributes.POSITION);
const ci = accessor(C, cm.prim.indices), bi = accessor(B, bm.prim.indices);
const cu = accessor(C, cm.prim.attributes.TEXCOORD_0), bu = accessor(B, bm.prim.attributes.TEXCOORD_0);
ok(ci.a.count === TRIS * 3, `candidate tris ${ci.a.count / 3} != ${TRIS}`);
ok(bi.a.count === TRIS * 3, `baseline tris ${bi.a.count / 3} != ${TRIS}`);
ok(cp.a.count === VERTS && bp.a.count === VERTS, `verts ${cp.a.count}/${bp.a.count} != ${VERTS}`);
ok(sha(ci.bytes) === sha(bi.bytes), 'index buffer differs from baseline');
ok(sha(cu.bytes) === sha(bu.bytes), 'UV buffer differs from baseline');
let maxDy = 0, minY = [Infinity, Infinity, Infinity], maxY = [-Infinity, -Infinity, -Infinity], maxEdge = 0, maxArea = 0;
for (let i = 0; i < VERTS; i++) {
  const cx = cp.data[i * 3], cy = cp.data[i * 3 + 1], cz = cp.data[i * 3 + 2];
  const bx = bp.data[i * 3], by = bp.data[i * 3 + 1], bz = bp.data[i * 3 + 2];
  if (!(cx === bx && cz === bz)) { fails.push(`vertex ${i} X/Z differs (${cx},${cz}) vs (${bx},${bz})`); break; }
  if (cy > by + 1e-6) { fails.push(`vertex ${i} Y raised ${cy - by}`); break; }
  maxDy = Math.max(maxDy, by - cy);
  minY = [Math.min(minY[0], cx), Math.min(minY[1], cy), Math.min(minY[2], cz)];
  maxY = [Math.max(maxY[0], cx), Math.max(maxY[1], cy), Math.max(maxY[2], cz)];
}
for (let t = 0; t < TRIS; t++) {
  const v = [ci.data[t * 3], ci.data[t * 3 + 1], ci.data[t * 3 + 2]].map(i => [cp.data[i * 3], cp.data[i * 3 + 1], cp.data[i * 3 + 2]]);
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  maxEdge = Math.max(maxEdge, d(v[0], v[1]), d(v[1], v[2]), d(v[2], v[0]));
  const u = [v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]], w = [v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]];
  const cx = u[1] * w[2] - u[2] * w[1], cy = u[2] * w[0] - u[0] * w[2], cz = u[0] * w[1] - u[1] * w[0];
  maxArea = Math.max(maxArea, 0.5 * Math.hypot(cx, cy, cz));
}
ok(maxDy <= 2.594, `Y relief ${maxDy} exceeds 2.594`);
const near = (a, b) => Math.abs(a - b) < 1e-2;
ok(near(minY[0], -17.27) && near(minY[1], -177.1) && near(minY[2], -176.28), 'baseline min bounds changed: ' + minY);
ok(near(maxY[0], 494.46) && near(maxY[1], 387.38) && near(maxY[2], 168.66), 'baseline max bounds changed: ' + maxY);
ok(maxY[0] > Math.abs(minY[0]), 'pivot not positive-X');
ok(maxEdge < 100, `maxEdge ${maxEdge} suggests shard (gate <100)`);
ok(maxArea < 900, `maxArea ${maxArea} suggests shard (gate <900)`);
ok(cm.mat.name === 'RS_Mountain' && bm.mat.name === 'RS_Mountain', 'material name drift');
ok(Math.abs(cm.mat.pbrMetallicRoughness.roughnessFactor - 0.92) < 1e-6, 'candidate roughness != 0.92');
ok(Math.abs(cm.mat.normalTexture.scale - 0.83) < 1e-6, 'candidate normalScale != 0.83');
ok(Math.abs(bm.mat.pbrMetallicRoughness.roughnessFactor - 0.88) < 1e-6, 'baseline roughness != 0.88');
ok(C.json.images && C.json.images.length === 2, 'expected 2 embedded images');
// textures
ok(sha(fs.readFileSync(candAtlas)) === CAND_ATLAS_SHA, 'candidate atlas sha mismatch');
ok(sha(fs.readFileSync(candNrm)) === CAND_NRM_SHA, 'candidate normal sha mismatch');
ok(sha(fs.readFileSync(baseAtlas)) === BASE_ATLAS_SHA, 'baseline atlas sha mismatch');
ok(sha(fs.readFileSync(baseNrm)) === BASE_NRM_SHA, 'baseline normal sha mismatch');
for (const [f, w] of [[candAtlas, 1], [candNrm, 1]]) {
  const p = fs.readFileSync(f);
  ok(p.readUInt32BE(0) === 0x89504e47, 'not PNG ' + f);
  ok(p.readUInt32BE(16) === 1024 && p.readUInt32BE(20) === 1024, 'atlas not 1024x1024 ' + f);
  ok(p[24] === 8 && p[25] === 2, 'not 8-bit RGB ' + f);
}
// linked models untouched vs baseline copy
if (baseMount !== '-' && wtRoot !== '-') {
  const man = JSON.parse(fs.readFileSync(wtRoot + '/assets/models/mountains/manifest.json', 'utf8'));
  let checked = 0;
  for (const e of man.models || man.entries || []) {
    const dst = e.dst || e.path; if (!dst || /cliff_wall\.glb$/.test(dst)) continue;
    const a = wtRoot + '/' + dst, c = baseMount + '/' + dst.split('/').slice(3).join('/');
    if (!fs.existsSync(c)) continue;
    ok(sha(fs.readFileSync(a)) === sha(fs.readFileSync(c)), 'linked model changed: ' + dst);
    checked++;
  }
  ok(checked >= 8, 'linked-model check covered only ' + checked);
}
// worktree byte identity with candidate
if (wtRoot !== '-') {
  ok(sha(fs.readFileSync(wtRoot + '/assets/models/mountains/cliff_wall.glb')) === CAND_SHA, 'worktree cliff_wall.glb != candidate');
  ok(sha(fs.readFileSync(wtRoot + '/assets/models/mountains/mountain_atlas.png')) === CAND_ATLAS_SHA, 'worktree atlas != candidate');
  ok(sha(fs.readFileSync(wtRoot + '/assets/models/mountains/mountain_normal.png')) === CAND_NRM_SHA, 'worktree normal != candidate');
}
if (fails.length) { console.error('STRUCTURE FAIL:\n- ' + fails.join('\n- ')); process.exit(1); }
console.log(JSON.stringify({ ok: true, tris: TRIS, verts: VERTS, maxDy: +maxDy.toFixed(3), maxEdge: +maxEdge.toFixed(2), maxArea: +maxArea.toFixed(1), bounds: [minY, maxY] }));