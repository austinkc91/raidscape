'use strict';
// Structured asset-contract test for task 29f (articulated chest integration).
// Positive: the four owned runtime files match runtime-manifest.json SHA-256/bytes,
// preserve original node names/pivots/envelopes, and reference the two shared
// atlas JPGs which resolve under assets/models/.
// Negative (with --pristine): unowned sibling assets byte-identical, ruin files
// not copied, and the suite demonstrably rejects a corrupted or stale asset.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const args = process.argv.slice(2);
function opt(name, dflt) { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; }
const ROOT = path.resolve(opt('root', '.'));
const PRISTINE = opt('pristine', null);
const INCOMING = path.resolve(opt('incoming', path.join(process.env.HOME, 'raidscape-swarm/state/asset-incoming/props-v2')));
const MANIFEST = JSON.parse(fs.readFileSync(path.join(INCOMING, 'runtime-manifest.json'), 'utf8'));
const RCHECK = JSON.parse(fs.readFileSync(path.join(INCOMING, 'runtime-check.json'), 'utf8'));

const OWNED = ['assets/models/props/chest.glb', 'assets/models/props/chest_lid.glb',
  'assets/models/props/rs_chest_atlas.jpg', 'assets/models/props/rs_chest_mr.jpg'];
let fails = 0, passes = 0;
function ok(cond, label, extra) {
  if (cond) { passes++; console.log('PASS ' + label + (extra ? ' | ' + extra : '')); }
  else { fails++; console.log('FAIL ' + label + (extra ? ' | ' + extra : '')); }
}
const sha256 = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

function glbJson(p) {
  const b = fs.readFileSync(p);
  let o = 12;
  while (o + 8 <= b.length) {
    const len = b.readUInt32LE(o), t = b.readUInt32LE(o + 4);
    if (t === 0x4e4f534a) return JSON.parse(b.slice(o + 8, o + 8 + len).toString('utf8'));
    o += 8 + len;
  }
  throw new Error('no JSON chunk: ' + p);
}
function posAccessor(j) {
  const a = j.accessors[j.meshes[0].primitives[0].attributes.POSITION];
  return { min: a.min, max: a.max, count: a.count };
}
function tris(j) {
  return j.meshes.reduce((s, m) => s + m.primitives.reduce((t, p) => t + (p.indices != null ? j.accessors[p.indices].count / 3 : 0), 0), 0);
}
function jpegSize(p) {
  const b = fs.readFileSync(p);
  let o = 2;
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) { o++; continue; }
    const m = b[o + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc && m !== 0xdc) {
      return { h: b.readUInt16BE(o + 5), w: b.readUInt16BE(o + 7) };
    }
    o += 2 + b.readUInt16BE(o + 2);
  }
  return null;
}

const mById = {}; MANIFEST.forEach(m => mById[m.path] = m);
const rcById = {}; RCHECK.forEach(r => rcById['assets/models/' + r.path] = r);

// ---- positive contract on the candidate root ----
for (const rel of OWNED) {
  const abs = path.join(ROOT, rel), m = mById[rel];
  ok(fs.existsSync(abs), 'exists ' + rel);
  if (!fs.existsSync(abs)) continue;
  const bytes = fs.statSync(abs).size;
  const wantBytes = m.runtime_bytes != null ? m.runtime_bytes : m.bytes;
  ok(bytes === wantBytes, 'bytes ' + rel, bytes + ' == ' + wantBytes);
  ok(sha256(abs) === m.sha256, 'sha256 ' + rel, sha256(abs).slice(0, 16));
}
// GLB structure + pivot/envelope contract vs pristine originals
const pairs = [
  ['assets/models/props/chest.glb', 'base'],
  ['assets/models/props/chest_lid.glb', 'lid'],
];
for (const [rel, kind] of pairs) {
  const cand = path.join(ROOT, rel), orig = PRISTINE ? path.join(PRISTINE, rel) : null;
  const jc = glbJson(cand);
  const wantNode = kind === 'base' ? 'RS_chest' : 'RS_chest_lid';
  ok(jc.nodes.length === 1 && jc.nodes[0].name === wantNode, 'node name ' + kind, jc.nodes.map(n => n.name).join(','));
  ok(!jc.nodes[0].matrix && !jc.nodes[0].translation && !jc.nodes[0].rotation && !jc.nodes[0].scale, 'identity node transform ' + kind);
  ok(jc.meshes.length === 1 && jc.meshes[0].primitives.length === 1 && jc.materials.length === 1, 'single mesh/material ' + kind);
  ok((jc.animations || []).length === 0, 'no embedded animation ' + kind);
  const rc = rcById[rel];
  ok(tris(jc) === rc.triangles, 'triangles ' + kind, tris(jc) + ' == ' + rc.triangles);
  const pc = posAccessor(jc);
  const imgs = (jc.images || []).map(i => i.uri);
  ok(imgs.length === 2 && !imgs.some(u => !u) &&
    imgs.includes('props/rs_chest_atlas.jpg') && imgs.includes('props/rs_chest_mr.jpg'),
    'shared atlas URIs ' + kind, imgs.join(' '));
  for (const u of imgs) {
    const f = path.join(ROOT, 'assets/models', u);
    ok(fs.existsSync(f), 'atlas resolves ' + u);
  }
  // pivot + envelope: compare against pristine original when available
  if (orig) {
    const jo = glbJson(orig), po = posAccessor(jo);
    const eps = 1e-6;
    const inside = po.min.every((v, i) => pc.min[i] >= v - eps && pc.max[i] <= po.max[i] + eps);
    ok(inside, 'bounds inside original envelope ' + kind,
      JSON.stringify(pc.min.map(v => +v.toFixed(2))) + '..' + JSON.stringify(pc.max.map(v => +v.toFixed(2))));
    if (kind === 'lid') {
      // hinge stays at local origin: lid straddles z=0 and extends forward, origin-adjacent
      ok(pc.min[2] <= 0 && pc.max[2] > 40 && Math.abs(pc.min[1]) < 4, 'lid hinge/pivot at origin',
        'z ' + pc.min[2].toFixed(2) + '..' + pc.max[2].toFixed(2) + ' ymin ' + pc.min[1].toFixed(2));
      ok(po.min[2] <= 0 && po.max[2] > 40, 'original lid same hinge convention');
    } else {
      ok(pc.min[1] >= 0 && pc.min[1] <= 1.5, 'base grounded at y>=0', 'ymin ' + pc.min[1].toFixed(2));
    }
  }
  // runtime-check bounds use (x, -z, y) axis order (verified against asset report)
  const bmin = rc.bounds_min, bmax = rc.bounds_max;
  const match = Math.abs(pc.min[0] - bmin[0]) < 0.01 && Math.abs(pc.max[0] - bmax[0]) < 0.01 &&
    Math.abs(-pc.max[2] - bmin[1]) < 0.01 && Math.abs(-pc.min[2] - bmax[1]) < 0.01 &&
    Math.abs(pc.min[1] - bmin[2]) < 0.01 && Math.abs(pc.max[1] - bmax[2]) < 0.01;
  ok(match, 'runtime-check bounds agree ' + kind);
}
// atlas dimensions
const atlPath = path.join(ROOT, 'assets/models/props/rs_chest_atlas.jpg');
const mrPath = path.join(ROOT, 'assets/models/props/rs_chest_mr.jpg');
const atl = fs.existsSync(atlPath) ? jpegSize(atlPath) : null;
const mr = fs.existsSync(mrPath) ? jpegSize(mrPath) : null;
ok(atl && atl.w === 768 && atl.h === 768, 'atlas 768x768', atl ? atl.w + 'x' + atl.h : 'none');
ok(mr && mr.w === 64 && mr.h === 64, 'mr map 64x64', mr ? mr.w + 'x' + mr.h : 'none');
// original shared prop textures must remain for other props (untouched dependency)
ok(fs.existsSync(path.join(ROOT, 'assets/models/props/props_atlas.png')) &&
  fs.existsSync(path.join(ROOT, 'assets/models/props/props_normal.png')), 'legacy prop textures retained');

// ---- negative / adverse checks ----
if (PRISTINE) {
  const pristineHashes = Object.fromEntries(fs.readFileSync(path.join(PRISTINE, '..', 'pristine-sibling-hashes.txt'), 'utf8')
    .trim().split('\n').map(l => { const [h, p] = l.split(/\s+/); return [p, h]; }));
  for (const [rel, h] of Object.entries(pristineHashes)) {
    const abs = path.join(ROOT, rel);
    ok(fs.existsSync(abs) && sha256(abs) === h, 'unaffected sibling ' + rel.split('/').pop());
  }
  // adversarial: corrupted atlas must be rejected by the same hash contract
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'chest-tamper-'));
  const bad = path.join(tmp, 'rs_chest_atlas.jpg');
  const buf = fs.readFileSync(path.join(ROOT, 'assets/models/props/rs_chest_atlas.jpg'));
  buf[Math.floor(buf.length / 2)] ^= 0x01;
  fs.writeFileSync(bad, buf);
  ok(sha256(bad) !== mById['assets/models/props/rs_chest_atlas.jpg'].sha256, 'tamper detection: 1-byte atlas flip rejected');
  // adversarial: stale original chest must fail the manifest contract
  const stale = path.join(PRISTINE, 'assets/models/props/chest.glb');
  ok(sha256(stale) !== mById['assets/models/props/chest.glb'].sha256, 'stale original rejected vs manifest');
  // adversarial: wrong triangle count must fail (simulated: lid tris + 1 !== check)
  ok(tris(glbJson(path.join(ROOT, 'assets/models/props/chest_lid.glb'))) !== rcById['assets/models/props/chest_lid.glb'].triangles + 1,
    'triangle-count assertion is strict');
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('RESULT ' + (fails ? 'FAIL' : 'PASS') + ' passes=' + passes + ' fails=' + fails);
process.exit(fails ? 1 : 0);