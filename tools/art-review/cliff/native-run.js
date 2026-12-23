'use strict';
// Native harness runner: node native-run.js ROOT OUT baseline|corrected
// Sets scenario EXP env in-process (no shell env prefixes allowed under proof-test), then runs
// bin/browser-harness.js with seed 424. HARNESS_NATIVE_GPU comes from proof-test --native-gpu.
const { execFileSync } = require('child_process');
const [root, out, which] = process.argv.slice(2);
if (!root || !out || !['baseline', 'corrected'].includes(which)) { console.error('usage: native-run.js ROOT OUT baseline|corrected'); process.exit(2); }
const E = { ...process.env };
if (which === 'baseline') Object.assign(E, {
  EXP_LABEL: 'baseline', EXP_SHA: 'a0add66fd0074b9f853ddb903974e474410a029d566d86af092ae7b8989dd819', EXP_GLB_BYTES: '171128',
  EXP_VERTS: '10056', EXP_ATLAS_SHA: 'eae41d556784a4d69f55f94b80d876ef1c89149d34d9f414a350f4e1dc6b1ebd',
  EXP_NORMAL_SHA: '5727754ef1b3ec6968f4b3767a17842c966085fd06e834ac58baf4453eb93f3b', EXP_NRMS: '1',
}); else Object.assign(E, {
  EXP_LABEL: 'corrected', EXP_SHA: '4ece70d28c8a3455d6c7142d7a888b0b82822b5e8955b16fc825092e8bfdffa6', EXP_GLB_BYTES: '171128',
  EXP_VERTS: '10056', EXP_ATLAS_SHA: 'dd1b907d88cd69b2a0732a20b1b73e65427dd6ae3c74299f1848d850cf07fab7',
  EXP_NORMAL_SHA: 'f70df5d3c65d250dbd33a32c29c3be1944a5d59131513f95dcf5383660ef68bf', EXP_NRMS: '0.83',
});
if (!process.env.BROKER) throw Error('Supply BROKER path');
E.HARNESS_NATIVE_GPU='1';
execFileSync(process.execPath,[process.env.BROKER,root,out,__dirname+'/scenario-corrected.js','424'],{env:E,stdio:'inherit'});
