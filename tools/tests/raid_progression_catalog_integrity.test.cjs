// Permanent regression gate: actual progression catalog reference integrity.
// The merged catalog (#427) must stay self-consistent: every recipe output /
// input / blueprint / skill requirement, every quest prerequisite / step /
// reward and every contract region / item / accepted-grade list / reward skill must resolve against
// the real loaded registries (RS.ITEMS, RS.SKILLS, quest ids, RS.Regions,
// RS.SpawnPoints). Genuine invalid references (bad reward skill, missing
// recipe item, missing quest prerequisite) must turn this suite RED.
// Run: node --test tools/tests/raid_progression_catalog_integrity.test.cjs
'use strict';
const path = require('node:path');

const JS = ['utils', 'data', 'regions', 'items', 'equipment', 'skills', 'save', 'crafting',
  'sockets', 'alchemy', 'enchanting', 'quests', 'world_mountains', 'world_continent_data',
  'continent_progression', 'world_continent_profiles', 'world_continent_runtime'];

global.window = global;
global.RS = {};
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
for (const f of JS) require(path.join(__dirname, '..', '..', 'js', f + '.js'));
const R = global.window.RS;

const hasOwn = (o, k) => !!o && typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
const isItem = (id) => hasOwn(R.ITEMS, id);
const isSkill = (id) => hasOwn(R.SKILLS, id);
const posInt = (v) => Number.isInteger(v) && v > 0;
const uniqueIds = (xs) => new Set(xs.map((x) => x.id)).size === xs.length;

const problems = [];
const bad = (where, msg) => problems.push(where + ': ' + msg);

// ------------------------------------------------------------ crafting catalog
const recipes = R.Crafting.all();
if (recipes.length < 89) bad('crafting', 'catalog shrank to ' + recipes.length + ' recipes (need >= 89)');
if (!uniqueIds(recipes)) bad('crafting', 'duplicate recipe ids');
for (const r of recipes) {
  if (!isItem(r.out)) bad('recipe ' + r.id, 'output is not a real item: ' + r.out);
  if (r.skill && !isSkill(r.skill)) bad('recipe ' + r.id, 'skill is not real: ' + r.skill);
  if (r.blueprint && !isItem(r.blueprint)) bad('recipe ' + r.id, 'blueprint is not a real item: ' + r.blueprint);
  if (!Array.isArray(r.inputs) || r.inputs.length === 0) { bad('recipe ' + r.id, 'inputs missing/empty'); continue; }
  if (new Set(r.inputs.map((x) => x.id)).size !== r.inputs.length) bad('recipe ' + r.id, 'duplicate input ids');
  for (const x of r.inputs) {
    if (!isItem(x.id)) bad('recipe ' + r.id, 'input is not a real item: ' + x.id);
    if (!posInt(x.n)) bad('recipe ' + r.id, 'input count not a positive integer: ' + x.id + '=' + x.n);
  }
  for (const [k, v] of Object.entries(r.req || {})) {
    if (!isSkill(k)) bad('recipe ' + r.id, 'requirement skill is not real: ' + k);
    if (!posInt(v)) bad('recipe ' + r.id, 'requirement level not a positive integer: ' + k + '=' + v);
  }
}

// ------------------------------------------------------------ quest catalog
const quests = R.Quests.list;
if (quests.length < 14) bad('quests', 'catalog shrank to ' + quests.length + ' quests (need >= 14)');
if (!uniqueIds(quests)) bad('quests', 'duplicate quest ids');
const qids = new Set(quests.map((q) => q.id));
for (const q of quests) {
  if (q.requiresQuest && !qids.has(q.requiresQuest)) bad('quest ' + q.id, 'prerequisite quest does not exist: ' + q.requiresQuest);
  for (const z of q.requiresQuestAny || []) if (!qids.has(z)) bad('quest ' + q.id, 'any-prerequisite quest does not exist: ' + z);
  const stepIds = new Set((q.steps || []).map((s) => s.id));
  if (!q.steps || !q.steps.length) bad('quest ' + q.id, 'no steps');
  else if (stepIds.size !== q.steps.length) bad('quest ' + q.id, 'duplicate step ids');
  for (const st of q.steps || []) {
    if (!posInt(st.goal)) bad('quest ' + q.id, 'step goal not a positive integer: ' + st.id);
    if (st.requires && (!stepIds.has(st.requires) || st.requires === st.id)) bad('quest ' + q.id, 'step prerequisite invalid: ' + st.requires);
    for (const id of st.itemIds || []) if (!isItem(id)) bad('quest ' + q.id, 'step item is not real: ' + id);
  }
  for (const x of (q.rewards && q.rewards.items) || []) {
    if (!isItem(x.id)) bad('quest ' + q.id, 'reward item is not real: ' + x.id);
    if (!posInt(x.count)) bad('quest ' + q.id, 'reward count not a positive integer: ' + x.id + '=' + x.count);
  }
  for (const x of (q.rewards && q.rewards.xp) || []) {
    if (!isSkill(x.skill)) bad('quest ' + q.id, 'reward skill is not real: ' + x.skill);
    if (!posInt(x.amount)) bad('quest ' + q.id, 'reward XP not a positive integer: ' + x.skill + '=' + x.amount);
  }
  if (q.rewards && q.rewards.waystone && !R.SpawnPoints.has(q.rewards.waystone))
    bad('quest ' + q.id, 'reward waystone does not exist: ' + q.rewards.waystone);
}

// ------------------------------------------------------------ contracts catalog
const contracts = R.Contracts.list;
if (contracts.length < 9) bad('contracts', 'catalog shrank to ' + contracts.length + ' contracts (need >= 9)');
if (!uniqueIds(contracts)) bad('contracts', 'duplicate contract ids');
for (const c of contracts) {
  if (c.region && !R.Regions.has(c.region)) bad('contract ' + c.id, 'region does not exist: ' + c.region);
  if (c.item && !isItem(c.item)) bad('contract ' + c.id, 'goal item is not real: ' + c.item);
  if (!posInt(c.count)) bad('contract ' + c.id, 'goal count not a positive integer: ' + c.count);
  // Harvest contracts may carry an explicit accepted-grade list that harvest
  // tracking counts against; every entry must be a real item and the list
  // must never be empty (an empty list would silently void the contract).
  if (c.items !== undefined) {
    if (!Array.isArray(c.items) || c.items.length === 0) {
      bad('contract ' + c.id, 'accepted grade items missing/empty');
    } else {
      if (new Set(c.items).size !== c.items.length) bad('contract ' + c.id, 'duplicate accepted grade ids');
      for (const g of c.items) {
        if (typeof g !== 'string' || !isItem(g)) bad('contract ' + c.id, 'accepted grade item is not real: ' + g);
      }
    }
  }
  for (const x of c.rewardXp || []) {
    if (!isSkill(x.skill)) bad('contract ' + c.id, 'reward skill is not real: ' + x.skill);
    if (!posInt(x.xp)) bad('contract ' + c.id, 'reward XP not a positive integer: ' + x.skill + '=' + x.xp);
  }
}

if (problems.length) {
  console.log('RAID_PROGRESSION_CATALOG_RED invalid references=' + problems.length);
  for (const p of problems.slice(0, 20)) console.log('INVALID', p);
  throw new Error('RAID_PROGRESSION_CATALOG_RED: ' + problems.length + ' invalid progression catalog reference(s)');
}
console.log('RAID_PROGRESSION_CATALOG_GREEN recipes=' + recipes.length +
  ' quests=' + quests.length + ' contracts=' + contracts.length + ' invalid=0');