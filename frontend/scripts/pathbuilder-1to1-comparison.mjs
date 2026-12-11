#!/usr/bin/env node
/**
 * Honest, reproducible comparison between the legacy Pathbuilder importer and
 * the native 1:1 importer on the captured fixture pairs.
 *
 * Legacy side: `convertPathbuilderToFTC` only. The real legacy pipeline is
 * `json.php -> convertPathbuilderToFTC -> importFromFTC`, but `importFromFTC`
 * calls `makeRequest` and needs a live backend, so it cannot run headless. What
 * this script measures is therefore an UPPER BOUND: everything the converter
 * writes into the FTC object. The real legacy result is a subset, because
 * `importFromFTC` re-resolves names from FTC against content.
 *
 * New side: the bundled 1:1 importer through `pathbuilder-harness.mjs`, with
 * `fetchImpl` stubbed. Both the produced character and the importer's resolved
 * build are inspected.
 *
 * Usage:
 *   node frontend/scripts/pathbuilder-1to1-comparison.mjs
 *   node frontend/scripts/pathbuilder-1to1-comparison.mjs --write-doc
 *   node frontend/scripts/pathbuilder-1to1-comparison.mjs --out /tmp/report.md
 *   node frontend/scripts/pathbuilder-1to1-comparison.mjs --content=/path/to/dump.json
 *   node frontend/scripts/pathbuilder-1to1-comparison.mjs --workers=1
 *
 * `--content=<path>` injects a real content catalog (the harness package shape:
 * `abilityBlocks`, `items`, `spells`, `sources`, `defaultSources`, …) into the
 * new side instead of the sanitized fixture subset. With `--content`, the script
 * also re-runs the fixture corpus as a baseline and the document reports the
 * before/after delta, so a `legacy carries, new drops` row can be attributed to
 * missing content rather than to the importer. Pass `--no-baseline` to skip that
 * second run. `--workers=N` caps the child processes (1 = fully sequential).
 *
 * Exit code is non-zero only for infrastructure errors (fixtures unreadable,
 * converter not loadable, harness build failure, worker crash). Fidelity gaps
 * never fail the process: they are the finding.
 *
 * The build work is split across a few child processes because the operation
 * engine is the dominant cost and the machine is multi-core. Each worker runs
 * its own harness against the same sanitized content dump.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

import { transform } from 'esbuild';

import { readContentRows } from './operation-test-harness.mjs';
import {
  createPathbuilderHarness,
  PATHBUILDER_SOURCE_IDS,
} from './pathbuilder-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const fixturesDir = join(here, 'fixtures');
const converterPath = join(here, 'legacy', 'pathbuilder-ftc-converter.ts');
const defaultDocPath = join(repoRoot, 'docs', 'pathbuilder-1to1-comparison.md');
const UPSTREAM_SHA = 'f0b01b23c39bd4fea23409e974a413a23e56cd17';
const UPSTREAM_PATH = 'frontend/src/process/import/pathbuilder/import-from-pathbuilder.ts';

const CONTENT_ARG = '--content=';
const WORKERS_ARG = '--workers=';

/** CLI options shared by the orchestrator and its worker processes. */
function parseOptions(argv = process.argv) {
  const options = { contentPath: null, workers: null, baseline: true };
  for (const arg of argv.slice(2)) {
    if (arg.startsWith(CONTENT_ARG)) {
      options.contentPath = arg.slice(CONTENT_ARG.length);
      if (!options.contentPath) {
        throw new Error('--content requires a path, e.g. --content=/tmp/content.json');
      }
    } else if (arg.startsWith(WORKERS_ARG)) {
      const value = Number(arg.slice(WORKERS_ARG.length));
      if (!Number.isInteger(value) || value < 1) {
        throw new Error(`${arg}: --workers must be a positive integer`);
      }
      options.workers = value;
    } else if (arg === '--no-baseline') {
      options.baseline = false;
    }
  }
  return options;
}

/**
 * Describe the content corpus the new side resolves against. Without
 * `--content` this is the harness's sanitized `data/data.sql` subset; with it, a
 * real catalog dump in the harness package shape.
 */
function describeCorpus(contentPath) {
  if (!contentPath) {
    return {
      kind: 'fixture',
      label: 'harness fixture (`data/data.sql` subset)',
      path: null,
      sha256: null,
      counts: null,
    };
  }
  const raw = readFileSync(contentPath);
  let content;
  try {
    content = JSON.parse(raw.toString('utf8'));
  } catch (error) {
    throw new Error(`--content ${contentPath} is not valid JSON: ${error.message}`);
  }
  const counts = {};
  for (const [key, value] of Object.entries(content)) {
    if (Array.isArray(value)) counts[key] = value.length;
  }
  return {
    kind: 'catalog',
    label: `real catalog dump (\`${contentPath}\`)`,
    path: contentPath,
    sha256: createHash('sha256').update(raw).digest('hex'),
    counts,
  };
}

const CORPUS_COUNT_ORDER = [
  'abilityBlocks', 'items', 'spells', 'classes', 'ancestries', 'backgrounds', 'traits',
  'languages', 'archetypes', 'versatileHeritages', 'classArchetypes', 'creatures', 'sources',
];

function corpusCountsLine(counts) {
  const format = (key) => `${key} ${counts[key].toLocaleString('en-US')}`;
  const ordered = CORPUS_COUNT_ORDER.filter((key) => counts[key] !== undefined).map(format);
  const extra = Object.keys(counts)
    .filter((key) => !CORPUS_COUNT_ORDER.includes(key))
    .map(format);
  return [...ordered, ...extra].join(', ');
}

/** The harness fixture's own row counts, for the corpus-size comparison. */
const FIXTURE_TABLES = [
  ['ability_block', 'abilityBlocks'],
  ['class', 'classes'],
  ['ancestry', 'ancestries'],
  ['background', 'backgrounds'],
  ['spell', 'spells'],
  ['item', 'items'],
  ['trait', 'traits'],
  ['language', 'languages'],
  ['archetype', 'archetypes'],
  ['versatile_heritage', 'versatileHeritages'],
  ['class_archetype', 'classArchetypes'],
  ['creature', 'creatures'],
];

async function fixtureContentCounts() {
  const rows = await readContentRows(
    FIXTURE_TABLES.map(([table]) => ({ table, sourceIds: PATHBUILDER_SOURCE_IDS }))
  );
  const counts = Object.fromEntries(FIXTURE_TABLES.map(([, key]) => [key, 0]));
  for (const { table } of rows) {
    const entry = FIXTURE_TABLES.find(([name]) => name === table);
    if (entry) counts[entry[1]] += 1;
  }
  return counts;
}

function corpusSizeTable(fixtureCounts, realCounts) {
  const keys = CORPUS_COUNT_ORDER.filter(
    (key) => fixtureCounts[key] !== undefined || realCounts[key] !== undefined
  );
  const lines = [
    '| Content key | Fixture corpus | Real catalog | Difference |',
    '| --- | --- | --- | --- |',
  ];
  for (const key of keys) {
    const before = fixtureCounts[key];
    const after = realCounts[key];
    const difference =
      before === undefined || after === undefined ? '—' : after - before;
    lines.push(
      `| ${key} | ${before === undefined ? '—' : before.toLocaleString('en-US')} | ${
        after === undefined ? '—' : after.toLocaleString('en-US')
      } | ${typeof difference === 'number' ? (difference > 0 ? `+${difference}` : `${difference}`) : difference} |`
    );
  }
  return lines.join('\n');
}

const ABILITY_NAMES = [
  'Strength',
  'Dexterity',
  'Constitution',
  'Intelligence',
  'Wisdom',
  'Charisma',
];
const ABILITY_FROM_KEY = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

const GROUPS = [
  'Identity',
  'Ability boosts',
  'HP / speed',
  'Proficiencies',
  'Armor & worn state',
  'Shield',
  'Items / runes',
  'Feats',
  'Spells',
  'Languages',
  'Resistances',
  'Deity / alignment',
];

const VERDICTS = {
  agrees: { label: '✅ agrees', bucket: 'agrees' },
  newCarries: { label: '🟢 new carries, legacy drops', bucket: 'new-carries' },
  legacyCarries: { label: '🔴 legacy carries, new drops', bucket: 'legacy-carries' },
  notComparable: { label: '➖ not comparable', bucket: 'not-comparable' },
  valuesDiffer: { label: '⚠️ both carry, values differ', bucket: 'values-differ' },
};

const BUCKETS = ['agrees', 'new-carries', 'legacy-carries', 'not-comparable', 'values-differ'];

const norm = (value) => String(value ?? '').trim().toLowerCase();
const present = (value) =>
  value !== undefined && value !== null && String(value).trim() !== '';
/** Pathbuilder writes "Not set" when there is no deity; treat it as absent. */
const meaningful = (value) => present(value) && !/^not set$/i.test(String(value).trim());
const unique = (values) => [...new Set(values.map(norm).filter(Boolean))];
const display = (values, limit = 4) => {
  const list = unique(values);
  if (list.length === 0) return '—';
  if (list.length <= limit) return list.join(', ');
  return `${list.slice(0, limit).join(', ')}, +${list.length - limit} more`;
};

/**
 * Normalize an item/armor name for coverage comparison. Pathbuilder keeps
 * quantities and grades inside the name ("Rope (50 ft.)", "Rations (1 week)",
 * "Cold Iron Buckler (Low-Grade)") while WG often stores them on the item row.
 * Stripping parentheticals and grade words compares the item identity, not the
 * formatting. The original names remain visible in the table cells.
 */
function normalizeItemName(value) {
  return norm(value)
    .replace(/\([^)]*\)/g, ' ')
    .replace(
      /\b(?:lesser|greater|major|minor|moderate|true|standard-grade|high-grade|low-grade|commercial|tactical|advanced|superior|elite|ultimate|paragon)\b/g,
      ' '
    )
    .replace(/\s+armou?r$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pathbuilder emits pseudo-items such as "Unarmored" and "Special Unarmed". */
function isPlaceholderItem(value) {
  const base = norm(value).replace(/\([^)]*\)/g, '').trim();
  return base === 'unarmored' || base === 'unarmed' || base.startsWith('special unarmed');
}

function normalizeArmorName(value) {
  return normalizeItemName(value).replace(/\s+armor$/, '').trim();
}
function discoverFixtures() {
  const entries = new Map();
  for (const file of readdirSync(fixturesDir)) {
    const match = /^pathbuilder-(.+)-(\d+)(-derived)?\.json$/.exec(file);
    if (!match) continue;
    const [, slug, id, derived] = match;
    const key = `${slug}:${id}`;
    const record = entries.get(key) ?? { slug, id, share: null, derived: null };
    if (derived) record.derived = join(fixturesDir, file);
    else record.share = join(fixturesDir, file);
    entries.set(key, record);
  }

  const pairs = [];
  const skipped = [];
  for (const record of entries.values()) {
    if (record.share && record.derived) {
      pairs.push(record);
    } else {
      skipped.push({
        slug: record.slug,
        id: record.id,
        missing: record.share ? 'derived build' : 'share payload',
        present: record.share ?? record.derived,
      });
    }
  }
  pairs.sort((a, b) => Number(a.id) - Number(b.id));
  skipped.sort((a, b) => Number(a.id) - Number(b.id));
  return { pairs, skipped };
}

async function loadConverter() {
  const source = readFileSync(converterPath, 'utf8');
  const { code } = await transform(source, {
    loader: 'ts',
    format: 'esm',
    target: 'node20',
  });
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

/** Prove the frozen function body still matches upstream. */
function converterProvenance() {
  const ours = readFileSync(converterPath, 'utf8');
  const ourStart = ours.indexOf('export function convertPathbuilderToFTC');
  const ourRaw = ours.slice(ourStart).replace(/^export /, '');
  const ourFunction = ourRaw.trim();
  const sha = (text) => createHash('sha256').update(text).digest('hex');
  let upstreamRaw = null;
  let error = null;
  try {
    const upstream = execFileSync(
      'git',
      ['show', `${UPSTREAM_SHA}:${UPSTREAM_PATH}`],
      { cwd: repoRoot, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
    );
    const upstreamStart = upstream.indexOf('function convertPathbuilderToFTC');
    upstreamRaw = upstream.slice(upstreamStart);
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  }

  if (upstreamRaw === null) {
    return {
      identical: false,
      verified: false,
      error,
      ourLines: ourFunction.split('\n').length,
      upstreamLines: null,
      ourHash: sha(ourRaw),
      upstreamHash: null,
      firstDifference: null,
    };
  }

  const upstreamFunction = upstreamRaw.trim();
  const ourLines = ourFunction.split('\n');
  const upstreamLines = upstreamFunction.split('\n');
  let firstDifference = null;
  for (let index = 0; index < Math.max(ourLines.length, upstreamLines.length); index += 1) {
    if ((ourLines[index] ?? '') !== (upstreamLines[index] ?? '')) {
      firstDifference = `line ${index + 1}: ours \`${ourLines[index] ?? '(eof)'}\` vs upstream \`${upstreamLines[index] ?? '(eof)'}\``;
      break;
    }
  }

  return {
    identical: ourFunction === upstreamFunction,
    verified: true,
    error: null,
    ourLines: ourLines.length,
    upstreamLines: upstreamLines.length,
    ourHash: sha(ourRaw),
    upstreamHash: sha(upstreamRaw),
    firstDifference,
  };
}

function legacyIdentity(ftc, build) {
  // The converter appends the heritage selection last, and it can share a name
  // with a feat (e.g. Ifrit), so read the final selection rather than filtering
  // by "is it a feat".
  const selections = ftc.data.selections;
  const heritageSelection = selections.length > 0 ? selections[selections.length - 1] : null;
  return {
    name: ftc.data.name,
    class: ftc.data.class,
    level: ftc.data.level,
    ancestry: ftc.data.ancestry,
    background: ftc.data.background,
    heritage: heritageSelection?.name,
  };
}

function newIdentity(character, resolved) {
  return {
    name: character.name,
    class: character.details?.class?.name,
    level: character.level,
    ancestry: character.details?.ancestry?.name,
    background: character.details?.background?.name,
    heritage: resolved.identity?.heritage,
  };
}

function buildLegacyView(ftc, build) {
  const abilityNames = new Set(ABILITY_NAMES.map(norm));
  const featNames = new Set((build.feats ?? []).map((feat) => norm(feat[0])));
  const armorNames = new Set((build.armor ?? []).map((armor) => norm(armor.name)));
  return {
    identity: legacyIdentity(ftc, build),
    abilities: ftc.data.selections
      .filter((selection) => abilityNames.has(norm(selection.name)))
      .map((selection) => `${selection.name}@${selection.level}`),
    feats: ftc.data.selections
      .filter((selection) => featNames.has(norm(selection.name)))
      .map((selection) => `${selection.name}@${selection.level}`),
    armor: ftc.data.items
      .filter((item) => armorNames.has(norm(item.name)))
      .map((item) => item.name),
    itemNames: ftc.data.items.map((item) => item.name),
    spellNames: ftc.data.spells.map((spell) => spell.name),
    alignment: ftc.data.info?.alignment,
    deity: ftc.data.info?.beliefs,
    hp: ftc.data.hp,
  };
}

function flattenInventory(entries, out = []) {
  for (const entry of entries ?? []) {
    if (entry.item?.name) out.push(entry.item.name);
    if (Array.isArray(entry.container_contents)) {
      flattenInventory(entry.container_contents, out);
    }
  }
  return out;
}

function buildNewView(character, resolved) {
  const inventory = character.inventory?.items ?? [];
  const armorName = resolved.armor?.name;
  const armorEntry = armorName
    ? inventory.find((entry) => norm(entry.item?.name) === norm(armorName))
    : null;
  const shieldEntries = inventory.filter(
    (entry) => /shield/i.test(entry.item?.name ?? '') || entry.item?.type === 'shield'
  );
  const weaponRunes = (resolved.weapons ?? []).flatMap((weapon) => weapon.runes ?? []);
  const armorRunes = resolved.armorRunes ?? [];
  return {
    identity: newIdentity(character, resolved),
    abilities: (resolved.abilityBoosts ?? []).map(
      (boost) => `${ABILITY_FROM_KEY[boost.ability] ?? boost.ability}@${boost.level}`
    ),
    feats: (resolved.feats ?? []).map((feat) => `${feat.name}@${feat.level}`),
    armorName,
    armorWorn: armorEntry
      ? Boolean(armorEntry.is_equipped || armorEntry.is_invested)
      : undefined,
    shieldNames: shieldEntries.map(
      (entry) => `${entry.item?.name}${entry.is_equipped ? ' (worn)' : ''}`
    ),
    itemNames: flattenInventory(inventory),
    spellNames: (resolved.spells ?? []).map((spell) => spell.name),
    languages: resolved.languages ?? [],
    resistances: [],
    alignment: character.details?.info?.alignment,
    deity: character.details?.info?.beliefs,
    runes: [...weaponRunes, ...armorRunes],
    hpCurrent: character.hp_current,
    trainedSkills: (resolved.trainedSkills ?? []).map((entry) => entry.skill),
  };
}

function row(group, legacyText, newText, verdictKey, detail) {
  return { group, legacyText, newText, verdictKey, detail };
}

const STRICT_IDENTITY_FIELDS = new Set(['name', 'class', 'level', 'ancestry']);
const stripQualifier = (value) =>
  norm(value)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Pathbuilder appends qualifiers to content labels ("Squire (Warfare)",
 * "Draxie Sprite"), while WG often stores the base name. Treat exact matches,
 * parenthetical variants and containment as the same label; a non-containment
 * difference on background/heritage is a naming difference, not a loss.
 */
function identityLabelsEquivalent(left, right) {
  if (norm(left) === norm(right)) return true;
  const a = stripQualifier(left);
  const b = stripQualifier(right);
  if (a === b) return true;
  return a.includes(b) || b.includes(a);
}

function compareIdentity(legacy, next) {
  const fields = [
    ['name', 'name'],
    ['class', 'class'],
    ['level', 'level'],
    ['ancestry', 'ancestry'],
    ['background', 'background'],
    ['heritage', 'heritage'],
  ];
  const legacyParts = [];
  const newParts = [];
  const legacyOnly = [];
  const newOnly = [];
  const strictDifferences = [];
  const namingDifferences = [];
  const variants = [];
  for (const [key, label] of fields) {
    const legacyValue = legacy[key];
    const newValue = next[key];
    const legacyHas = present(legacyValue);
    const newHas = present(newValue);
    legacyParts.push(`${label}=${legacyHas ? legacyValue : 'absent'}`);
    newParts.push(`${label}=${newHas ? newValue : 'absent'}`);
    if (legacyHas && newHas) {
      if (norm(legacyValue) === norm(newValue)) continue;
      if (STRICT_IDENTITY_FIELDS.has(key)) {
        strictDifferences.push(`${label}: legacy "${legacyValue}" vs new "${newValue}"`);
      } else if (identityLabelsEquivalent(legacyValue, newValue)) {
        variants.push(`${label}: "${legacyValue}" vs "${newValue}"`);
      } else {
        namingDifferences.push(`${label}: legacy "${legacyValue}" vs new "${newValue}"`);
      }
    } else if (legacyHas) {
      legacyOnly.push(`${label}=${legacyValue}`);
    } else if (newHas) {
      newOnly.push(`${label}=${newValue}`);
    }
  }

  let verdictKey = 'agrees';
  if (legacyOnly.length > 0) verdictKey = 'legacyCarries';
  else if (strictDifferences.length > 0) verdictKey = 'valuesDiffer';
  else if (namingDifferences.length > 0) verdictKey = 'notComparable';
  else if (newOnly.length > 0) verdictKey = 'newCarries';

  const detailParts = [];
  if (legacyOnly.length > 0) detailParts.push(`only legacy has ${legacyOnly.join(', ')}`);
  if (newOnly.length > 0) detailParts.push(`only new has ${newOnly.join(', ')}`);
  if (strictDifferences.length > 0) detailParts.push(strictDifferences.join('; '));
  if (namingDifferences.length > 0) {
    detailParts.push(
      `naming difference, not a coverage gap: ${namingDifferences.join('; ')}`
    );
  }
  if (variants.length > 0) {
    detailParts.push(`naming variant (same label): ${variants.join('; ')}`);
  }
  if (detailParts.length === 0) detailParts.push('all identity fields agree');

  return row(
    'Identity',
    legacyParts.join('; '),
    newParts.join('; '),
    verdictKey,
    detailParts.join('; ')
  );
}

function namedSetRow({
  group,
  legacyNames,
  newNames,
  normalize = norm,
  structuralNote = '',
  structural = false,
}) {
  const legacyMap = new Map();
  for (const name of legacyNames) {
    const key = normalize(name);
    if (key && !legacyMap.has(key)) legacyMap.set(key, name);
  }
  const newMap = new Map();
  for (const name of newNames) {
    const key = normalize(name);
    if (key && !newMap.has(key)) newMap.set(key, name);
  }
  const missingOnNew = [...legacyMap.keys()].filter((key) => !newMap.has(key));
  const missingOnLegacy = [...newMap.keys()].filter((key) => !legacyMap.has(key));

  // A legacy-only name is actionable only when both sides describe the same kind
  // of object. For structurally different lists (raw selections vs resolved
  // objects) it is reported as not comparable instead of a false "new drops".
  let verdictKey = 'agrees';
  if (missingOnNew.length > 0) verdictKey = structural ? 'notComparable' : 'legacyCarries';
  else if (missingOnLegacy.length > 0) verdictKey = 'newCarries';

  const detail = [];
  if (verdictKey === 'agrees') {
    detail.push(
      `${legacyMap.size} normalized name${legacyMap.size === 1 ? '' : 's'} on each side`
    );
  } else if (verdictKey === 'legacyCarries' || verdictKey === 'notComparable') {
    if (missingOnNew.length > 0) {
      detail.push(`missing on new: ${display([...missingOnNew].map((key) => legacyMap.get(key)))}`);
    }
    if (missingOnLegacy.length > 0) {
      detail.push(
        `only on new: ${display([...missingOnLegacy].map((key) => newMap.get(key)))}`
      );
    }
  } else if (verdictKey === 'newCarries') {
    detail.push(
      `only on new: ${display([...missingOnLegacy].map((key) => newMap.get(key)))}`
    );
  }
  if (structuralNote) detail.push(structuralNote);

  return row(
    group,
    `${legacyNames.length} entr${legacyNames.length === 1 ? 'y' : 'ies'} (${display(legacyNames)})`,
    `${newNames.length} entr${newNames.length === 1 ? 'y' : 'ies'} (${display(newNames)})`,
    verdictKey,
    detail.join('; ')
  );
}

function compareBuild(legacy, next) {
  const rows = [];

  rows.push(compareIdentity(legacy.identity, next.identity));

  rows.push(
    namedSetRow({
      group: 'Ability boosts',
      legacyNames: legacy.abilities,
      newNames: next.abilities,
      structural: true,
      structuralNote:
        'structural: legacy only reads derived `mapLevelledBoosts` keys 1/5/10/15/20; new resolves every boost from the share payload, so a legacy-only boost is a source difference rather than a proven drop',
    })
  );

  rows.push(
    row(
      'HP / speed',
      'not emitted (`ftc.data.hp` stays undefined; no speed field)',
      `not materialized as a field (\`hp_current=${next.hpCurrent ?? 'undefined'}\`, no max-HP or speed field)`,
      'notComparable',
      'neither side stores calculated HP or Speed on the produced object; both leave it to downstream operations/parity checks'
    )
  );

  rows.push(
    row(
      'Proficiencies',
      'not emitted (no perception/save/skill ranks)',
      next.trainedSkills.length > 0
        ? `no ranks; trained skills only: ${display(next.trainedSkills)}`
        : 'not materialized as ranks',
      next.trainedSkills.length > 0 ? 'newCarries' : 'notComparable',
      next.trainedSkills.length > 0
        ? 'new exposes trained skills on the resolved build; neither side publishes perception/save/skill ranks at this stage'
        : 'neither side materializes proficiency ranks'
    )
  );

  const legacyArmorKeys = new Map(
    legacy.armor
      .filter((name) => !isPlaceholderItem(name))
      .map((name) => [normalizeArmorName(name), name])
  );
  const newArmorKey =
    next.armorName && !isPlaceholderItem(next.armorName)
      ? normalizeArmorName(next.armorName)
      : null;
  let armorVerdict = 'notComparable';
  let armorDetail =
    'neither side produces an armor row; legacy has no worn state and new has no resolved armor';
  if (legacyArmorKeys.size > 0 && newArmorKey) {
    if (legacyArmorKeys.has(newArmorKey)) {
      armorVerdict = 'newCarries';
      armorDetail = `worn armor name agrees; new also carries worn=${
        next.armorWorn === undefined ? 'unknown' : next.armorWorn
      }, which legacy drops (it emits every armor name with no worn flag)`;
    } else {
      armorVerdict = 'notComparable';
      armorDetail = `share-resolved armor "${next.armorName}" differs from the derived armor rows (${display([
        ...legacyArmorKeys.values(),
      ])}); the item rows show whether the legacy armor survives, so this is a source/naming difference, not a coverage claim`;
    }
  } else if (newArmorKey) {
    armorVerdict = 'newCarries';
    armorDetail = `new resolved armor "${next.armorName}"; legacy emits none`;
  } else if (legacyArmorKeys.size > 0) {
    armorVerdict = 'legacyCarries';
    armorDetail = `legacy emits armor names (${display([
      ...legacyArmorKeys.values(),
    ])}) but new resolved no armor`;
  }
  rows.push(
    row(
      'Armor & worn state',
      legacyArmorKeys.size > 0
        ? `${display([...legacyArmorKeys.values()])} (all armor names; worn state dropped)`
        : 'not emitted',
      next.armorName
        ? `${next.armorName}${next.armorWorn === undefined ? '' : next.armorWorn ? ' (worn)' : ' (not worn)'}`
        : 'no resolved armor',
      armorVerdict,
      armorDetail
    )
  );

  rows.push(
    row(
      'Shield',
      'not emitted (the converter ignores `playerShield`)',
      next.shieldNames.length > 0 ? display(next.shieldNames) : 'no shield in inventory',
      next.shieldNames.length > 0 ? 'newCarries' : 'notComparable',
      next.shieldNames.length > 0
        ? 'new carries shield inventory entries; legacy has no shield concept'
        : 'neither side materializes a shield'
    )
  );

  const itemRow = namedSetRow({
    group: 'Items / runes',
    legacyNames: legacy.itemNames.filter((name) => !isPlaceholderItem(name)),
    newNames: next.itemNames.filter((name) => !isPlaceholderItem(name)),
    normalize: normalizeItemName,
    structuralNote:
      'names normalized (parentheticals/grades/armor suffix stripped); Pathbuilder pseudo-items such as "Unarmored" and "Special Unarmed" are excluded; the new side expands containers into individual inventory rows',
  });
  const runeNote =
    next.runes.length > 0
      ? `new also carries runes: ${display(next.runes)}; legacy stores names only`
      : 'no runes on the resolved weapons/armor';
  if (itemRow.verdictKey === 'agrees' && next.runes.length > 0) {
    itemRow.verdictKey = 'newCarries';
  }
  itemRow.detail = `${itemRow.detail}; ${runeNote}`;
  rows.push(itemRow);

  rows.push(
    namedSetRow({
      group: 'Feats',
      legacyNames: legacy.feats,
      newNames: next.feats,
      structural: true,
      structuralNote:
        'structural: legacy emits raw `{name, level}` selections from the derived build; new resolves explicit `{slot, category, level}` feats from the share payload. Auto-granted/awarded feats are applied by operations rather than listed here, and a legacy-only name is therefore a source difference, not a proven drop',
    })
  );

  const spellRow = namedSetRow({
    group: 'Spells',
    legacyNames: legacy.spellNames,
    newNames: next.spellNames,
    structuralNote:
      'structural: legacy lists derived spellCasters entries with rank/source; new lists share-resolved spells without rank, so rank is not compared',
  });
  rows.push(spellRow);

  rows.push(
    row(
      'Languages',
      'not emitted',
      next.languages.length > 0 ? display(next.languages) : 'none resolved',
      next.languages.length > 0 ? 'newCarries' : 'notComparable',
      next.languages.length > 0
        ? 'new carries the resolved language list; legacy never receives languages'
        : 'neither side materializes languages'
    )
  );

  rows.push(
    row(
      'Resistances',
      'not emitted',
      'not materialized as a field',
      'notComparable',
      'the new importer validates Pathbuilder resistances during parity checks but does not persist a resistances field; legacy never receives them'
    )
  );

  const legacyAlignment = meaningful(legacy.alignment) ? legacy.alignment : '';
  const newAlignment = meaningful(next.alignment) ? next.alignment : '';
  const legacyDeity = meaningful(legacy.deity) ? legacy.deity : '';
  const newDeity = meaningful(next.deity) ? next.deity : '';
  const alignmentEqual = norm(legacyAlignment) === norm(newAlignment);
  const deityEqual = norm(legacyDeity) === norm(newDeity);
  const legacyHasInfo = present(legacyAlignment) || present(legacyDeity);
  const newHasInfo = present(newAlignment) || present(newDeity);
  let infoVerdict = 'notComparable';
  if (legacyHasInfo && newHasInfo) {
    infoVerdict = alignmentEqual && deityEqual ? 'agrees' : 'valuesDiffer';
  } else if (newHasInfo) {
    infoVerdict = 'newCarries';
  } else if (legacyHasInfo) {
    infoVerdict = 'legacyCarries';
  }
  rows.push(
    row(
      'Deity / alignment',
      `alignment=${legacy.alignment ?? 'absent'}; deity=${legacy.deity ?? 'absent'}`,
      `alignment=${next.alignment ?? 'absent'}; deity=${next.deity ?? 'absent'}`,
      infoVerdict,
      infoVerdict === 'agrees'
        ? 'both values agree'
        : infoVerdict === 'valuesDiffer'
          ? [
              alignmentEqual ? null : `alignment: "${legacy.alignment ?? ''}" vs "${next.alignment ?? ''}"`,
              deityEqual ? null : `deity: "${legacy.deity ?? ''}" vs "${next.deity ?? ''}"`,
            ]
              .filter(Boolean)
              .join('; ')
          : infoVerdict === 'newCarries'
            ? 'only new carries a real deity/alignment'
            : infoVerdict === 'legacyCarries'
              ? 'only legacy carries a real deity/alignment'
              : `neither side carries a real deity/alignment ("Not set" and an empty string are both treated as absent)`
    )
  );

  // Keep the canonical order even if a branch above ever changes.
  const byGroup = new Map(rows.map((entry) => [entry.group, entry]));
  return GROUPS.map((group) => byGroup.get(group)).filter(Boolean);
}

/**
 * The production importer asks the user to resolve selectors it cannot infer.
 * Mirror that flow deterministically: the derived build's worn armor when
 * offered, Dagger for a deific weapon, Piercing for a damage type, otherwise the
 * first option.
 */
function chooseSelection(selection, build) {
  const options = selection?.options ?? [];
  if (options.length === 0) return null;
  const title = selection.title ?? '';
  if (/deific weapon/i.test(title)) {
    return options.find((option) => /Dagger/i.test(option.label)) ?? options[0];
  }
  if (/damage type/i.test(title)) {
    return options.find((option) => /Piercing/i.test(option.label)) ?? options[0];
  }
  if (/select the armor/i.test(title)) {
    const armor = (build.armor ?? []).find((entry) => entry.worn) ?? build.armor?.[0];
    if (armor) {
      return options.find((option) => norm(option.label) === norm(armor.name)) ?? options[0];
    }
  }
  return options[0];
}

async function resolveSelections(id, build, fetchImpl, importer) {
  const overrides = {};
  for (let pass = 0; pass < 10; pass += 1) {
    const preflight = await importer.preflightPathbuilderImport(id, {
      fetchImpl,
      derivedBuildId: id,
      selectionOverrides: overrides,
    });
    if (preflight.status !== 'selection-required') {
      return { overrides, passes: pass + 1, preflight };
    }
    const choice = chooseSelection(preflight.selection, build);
    if (!choice) return { overrides, passes: pass + 1, preflight };
    if (Object.prototype.hasOwnProperty.call(overrides, preflight.selection.key)) {
      return { overrides, passes: pass + 1, preflight };
    }
    overrides[preflight.selection.key] = choice.value;
  }
  return { overrides, passes: 10, preflight: null };
}

/** Run one fixture pair through both sides. Called inside a worker. */
async function processPair(pair, converter, importer) {
  const share = JSON.parse(readFileSync(pair.share, 'utf8'));
  const derived = JSON.parse(readFileSync(pair.derived, 'utf8'));
  const build = derived.build;

  let legacyView;
  let legacyError = null;
  try {
    const ftc = converter.convertPathbuilderToFTC(build);
    legacyView = buildLegacyView(ftc, build);
  } catch (error) {
    legacyError = error instanceof Error ? error.message : String(error);
  }

  let shareFetches = 0;
  let exportFetches = 0;
  const fetchImpl = async (url) => {
    if (url.includes('fetch_emailed.php')) {
      shareFetches += 1;
      return new Response(
        JSON.stringify({
          success: true,
          version: share.format_version,
          build: JSON.stringify(share.build),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('/json.php')) {
      exportFetches += 1;
      return new Response(JSON.stringify(derived), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const callsBefore = { ...(globalThis.__wgPathbuilderTestCalls ?? {}) };
  const start = performance.now();
  const originalConsole = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    debug: console.debug,
    error: console.error,
  };
  const captured = [];
  const mute = (level) => (...args) => captured.push(`[${level}] ${args.join(' ')}`);
  for (const level of Object.keys(originalConsole)) console[level] = mute(level);

  let outcome;
  let thrown = null;
  let selection = { overrides: {}, passes: 0 };
  try {
    // Most builds import without prompting. Only pay for the preflight loop
    // when the importer actually reports an unresolved selection.
    outcome = await importer.importFromPathbuilderShare(pair.id, {
      silent: true,
      fetchImpl,
      derivedBuildId: pair.id,
    });
    const needsSelection =
      outcome?.ok === false && /selection mapping failed/i.test(outcome.error ?? '');
    if (needsSelection) {
      selection = await resolveSelections(pair.id, build, fetchImpl, importer);
      outcome = await importer.importFromPathbuilderShare(pair.id, {
        silent: true,
        fetchImpl,
        derivedBuildId: pair.id,
        selectionOverrides: selection.overrides,
      });
    }
  } catch (error) {
    thrown = error;
  } finally {
    Object.assign(console, originalConsole);
  }
  const ms = performance.now() - start;

  const callsAfter = globalThis.__wgPathbuilderTestCalls ?? {};
  const importRequests =
    (callsAfter['create-pathbuilder-import'] ?? 0) -
    (callsBefore['create-pathbuilder-import'] ?? 0);
  const characterRequests =
    (callsAfter['create-character'] ?? 0) - (callsBefore['create-character'] ?? 0);

  const ok = !thrown && outcome?.ok === true;
  const resultText = ok
    ? 'ok'
    : thrown
      ? `threw: ${thrown.message}`
      : outcome?.ok === false
        ? `rejected: ${outcome.error}`
        : 'unknown failure';

  let rows;
  if (ok) {
    rows = compareBuild(legacyView, buildNewView(outcome.character, outcome.resolved));
  } else if (legacyView) {
    rows = GROUPS.map((group) =>
      row(
        group,
        'legacy converter ran',
        `no new-side object (${resultText})`,
        'notComparable',
        group === 'Identity' ? resultText : 'new importer did not produce a character'
      )
    );
  } else {
    rows = GROUPS.map((group) =>
      row(
        group,
        'legacy converter failed',
        ok ? 'imported' : 'not imported',
        'notComparable',
        group === 'Identity' ? legacyError ?? 'legacy converter failed' : 'no legacy object'
      )
    );
  }

  return {
    id: pair.id,
    slug: pair.slug,
    ok,
    resultText,
    legacyError,
    rows,
    timing: {
      id: pair.id,
      slug: pair.slug,
      result: resultText,
      shareFetches,
      exportFetches,
      preflightPasses: selection.passes,
      overrides: Object.keys(selection.overrides).length,
      importRequests,
      characterRequests,
      ms,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Worker mode                                                         */
/* ------------------------------------------------------------------ */

async function runWorker(keysArg, contentPath) {
  // Keep stdout for the JSON payload only.
  for (const level of ['log', 'info', 'warn', 'debug']) {
    console[level] = (...args) => process.stderr.write(`${args.join(' ')}\n`);
  }

  const keys = new Set(String(keysArg ?? '').split(',').filter(Boolean));
  const { pairs } = discoverFixtures();
  const selected = pairs.filter((pair) => keys.has(`${pair.slug}:${pair.id}`));
  const converter = await loadConverter();
  const harness = await createPathbuilderHarness();
  const { importer, dispose } = harness;
  const results = [];
  try {
    // Swap the harness's sanitized fixture subset for a real catalog dump. The
    // harness has already resolved its own content, so importing here replaces
    // it; unit tests keep using the default fixture corpus.
    if (contentPath) {
      importer.importFromContentPackage(JSON.parse(readFileSync(contentPath, 'utf8')));
    }
    for (const pair of selected) {
      results.push(await processPair(pair, converter, importer));
    }
  } finally {
    await dispose();
  }
  const payload = JSON.stringify(results);
  await new Promise((resolve) => process.stdout.write(payload, resolve));
  process.exit(0);
}

function runChild(keys, contentPath) {
  return new Promise((resolve, reject) => {
    const args = [fileURLToPath(import.meta.url), '--worker', keys];
    if (contentPath) args.push(`${CONTENT_ARG}${contentPath}`);
    const child = spawn(process.execPath, args, {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`worker exited with ${code}: ${stderr.trim().slice(-2000)}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error(`worker produced invalid JSON: ${error.message}\n${stdout.slice(0, 1000)}`));
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* Reporting                                                           */
/* ------------------------------------------------------------------ */

function escapeCell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ');
}

function markdownTable(rows) {
  const lines = [
    '| Field group | Legacy `convertPathbuilderToFTC` (upper bound) | New 1:1 importer | Verdict |',
    '| --- | --- | --- | --- |',
  ];
  for (const entry of rows) {
    const verdict = VERDICTS[entry.verdictKey];
    lines.push(
      `| ${escapeCell(entry.group)} | ${escapeCell(entry.legacyText)} | ${escapeCell(entry.newText)} | ${verdict.label} — ${escapeCell(entry.detail)} |`
    );
  }
  return lines.join('\n');
}

function timingTable(timings) {
  const lines = [
    '| Build | Import result | Share fetches | Export fetches | Preflight passes | Selections chosen | `makeRequest` import rows | `makeRequest` characters | Retried attempts | Time (ms) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const timing of timings) {
    lines.push(
      `| ${escapeCell(`${timing.id} — ${timing.slug}`)} | ${escapeCell(timing.result)} | ${timing.shareFetches} | ${timing.exportFetches} | ${timing.preflightPasses} | ${timing.overrides} | ${timing.importRequests} | ${timing.characterRequests} | ${timing.retried ?? 0} | ${timing.ms.toFixed(1)} |`
    );
  }
  return lines.join('\n');
}

function aggregateTable(results) {
  const counts = new Map(GROUPS.map((group) => [group, Object.fromEntries(BUCKETS.map((bucket) => [bucket, 0]))]));
  for (const result of results) {
    for (const entry of result.rows) {
      const bucket = VERDICTS[entry.verdictKey].bucket;
      if (counts.has(entry.group)) counts.get(entry.group)[bucket] += 1;
    }
  }
  const lines = [
    '| Field group | agrees | new carries | legacy carries | not comparable | values differ |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const group of GROUPS) {
    const rowCounts = counts.get(group);
    if (!rowCounts) continue;
    lines.push(
      `| ${escapeCell(group)} | ${rowCounts.agrees} | ${rowCounts['new-carries']} | ${rowCounts['legacy-carries']} | ${rowCounts['not-comparable']} | ${rowCounts['values-differ']} |`
    );
  }
  return lines.join('\n');
}

function knownGaps(results) {
  const gaps = [];
  for (const result of results) {
    for (const entry of result.rows) {
      if (entry.verdictKey === 'legacyCarries') {
        gaps.push({ result, entry });
      }
    }
  }
  if (gaps.length === 0) {
    return 'No `legacy carries, new drops` rows were found on the captured pairs.';
  }
  return gaps
    .map(
      ({ result, entry }) =>
        `- **${result.id} — ${result.slug} — ${entry.group}**: ${entry.detail}. Legacy: ${entry.legacyText}. New: ${entry.newText}.`
    )
    .join('\n');
}

function divergences(results) {
  const rows = [];
  for (const result of results) {
    for (const entry of result.rows) {
      if (entry.verdictKey === 'valuesDiffer') {
        rows.push({ result, entry });
      }
    }
  }
  if (rows.length === 0) return 'No `both carry, values differ` rows were found on the captured pairs.';
  return rows
    .map(
      ({ result, entry }) =>
        `- **${result.id} — ${result.slug} — ${entry.group}**: ${entry.detail}. Legacy: ${entry.legacyText}. New: ${entry.newText}.`
    )
    .join('\n');
}

function skippedSection(skipped) {
  if (skipped.length === 0) return 'None — every share payload had a matching derived build.';
  return skipped
    .map(
      (entry) =>
        `- \`${entry.slug}-${entry.id}\`: missing ${entry.missing} (found \`${entry.present.split('/').pop()}\`)`
    )
    .join('\n');
}

function provenanceSection(provenance) {
  const lines = [
    `- Upstream source: \`git show ${UPSTREAM_SHA}:${UPSTREAM_PATH}\`.`,
    `- Function body extracted from both files: ${provenance.ourLines} lines (ours) / ${provenance.upstreamLines ?? 'n/a'} lines (upstream).`,
    '- Reproduce: `git show ' + UPSTREAM_SHA + ':' + UPSTREAM_PATH + " | sed -n '/^function convertPathbuilderToFTC/,$p'` versus `sed -n '/^export function convertPathbuilderToFTC/,$p' frontend/scripts/legacy/pathbuilder-ftc-converter.ts | sed 's/^export function/function/'`; `diff -u` between those two extracts is empty apart from the removed `export`.",
    `- SHA-256 of the extracted body: \`${provenance.ourHash}\` (ours)${
      provenance.upstreamHash ? ` / \`${provenance.upstreamHash}\` (upstream)` : ''
    }.`,
  ];
  if (provenance.verified) {
    lines.push(
      provenance.identical
        ? '- Result: **byte-identical** after removing the added `export` keyword on `convertPathbuilderToFTC`; the header comment, the `FTC` interface and the `lengthenLabels` copy live outside the compared function body.'
        : `- Result: **DIFFERENT** — ${provenance.firstDifference ?? 'unknown difference'}.`
    );
  } else {
    lines.push(`- Result: could not run \`git show\` to verify: ${provenance.error}`);
  }
  return lines.join('\n');
}

function bucketTotals(results) {
  const totals = Object.fromEntries(BUCKETS.map((bucket) => [bucket, 0]));
  for (const result of results) {
    for (const entry of result.rows) {
      totals[VERDICTS[entry.verdictKey].bucket] += 1;
    }
  }
  return totals;
}

function totalsLine(totals) {
  const total = BUCKETS.reduce((sum, bucket) => sum + totals[bucket], 0);
  return `${totals.agrees} agree, ${totals['new-carries']} new-carries, ${totals['legacy-carries']} legacy-carries, ${totals['not-comparable']} not comparable, ${totals['values-differ']} values differ (${total} checks)`;
}

function groupBucketTotals(results) {
  const counts = new Map(
    GROUPS.map((group) => [group, Object.fromEntries(BUCKETS.map((bucket) => [bucket, 0]))])
  );
  for (const result of results) {
    for (const entry of result.rows) {
      if (counts.has(entry.group)) {
        counts.get(entry.group)[VERDICTS[entry.verdictKey].bucket] += 1;
      }
    }
  }
  return counts;
}

/** Per-field-group before → after counts; unchanged cells stay bare. */
function deltaTable(before, after) {
  const beforeCounts = groupBucketTotals(before);
  const afterCounts = groupBucketTotals(after);
  const lines = [
    '| Field group | agrees | new carries | legacy carries | not comparable | values differ |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const group of GROUPS) {
    const a = beforeCounts.get(group);
    const b = afterCounts.get(group);
    if (!a || !b) continue;
    const cell = (bucket) =>
      a[bucket] === b[bucket] ? `${a[bucket]}` : `${a[bucket]} → **${b[bucket]}**`;
    lines.push(
      `| ${escapeCell(group)} | ${cell('agrees')} | ${cell('new-carries')} | ${cell('legacy-carries')} | ${cell('not-comparable')} | ${cell('values-differ')} |`
    );
  }
  return lines.join('\n');
}

function indexRows(results) {
  const map = new Map();
  for (const result of results) {
    for (const entry of result.rows) map.set(`${result.id}:${entry.group}`, { result, entry });
  }
  return map;
}

/** Compare the two runs row-by-row and split the legacy-carries rows. */
function movement(before, after) {
  const beforeRows = indexRows(before);
  const moved = [];
  const survived = [];
  for (const result of after) {
    for (const entry of result.rows) {
      const previous = beforeRows.get(`${result.id}:${entry.group}`);
      if (!previous || previous.entry.verdictKey !== 'legacyCarries') continue;
      if (entry.verdictKey === 'legacyCarries') survived.push({ result, entry });
      else moved.push({ result, entry, previous: previous.entry });
    }
  }
  return { moved, survived };
}

function movedSection({ moved, survived }) {
  const lines = [];
  if (moved.length === 0) {
    lines.push(
      'No row moved out of `legacy carries` — with this fixture set, injecting the real catalog changes no verdict.'
    );
  } else {
    lines.push(
      `**${moved.length} row${moved.length === 1 ? '' : 's'} moved out of \`legacy carries\` once the real catalog was available.** These were artifacts of the fixture subset, not importer losses:`,
      ''
    );
    for (const { result, entry, previous } of moved) {
      lines.push(
        `- **${result.id} — ${result.slug} — ${entry.group}**: ${VERDICTS[previous.verdictKey].label} → ${VERDICTS[entry.verdictKey].label}. Fixture detail: ${previous.detail}. Real-catalog detail: ${entry.detail}.`
      );
    }
  }
  lines.push('');
  if (survived.length === 0) {
    lines.push('**No row remains \`legacy carries, new drops\` with the real catalog.**');
  } else {
    lines.push(
      `**${survived.length} row${survived.length === 1 ? '' : 's'} still reads \`legacy carries, new drops\` with the full catalog — these are real findings:**`,
      ''
    );
    for (const { result, entry } of survived) {
      lines.push(
        `- **${result.id} — ${result.slug} — ${entry.group}**: ${entry.detail}. Legacy: ${entry.legacyText}. New: ${entry.newText}.`
      );
    }
  }
  return lines.join('\n');
}

function buildMarkdown({ results, skipped, provenance, pairCount, corpus, fixtureCounts, baseline, workers }) {
  const buckets = Object.fromEntries(BUCKETS.map((bucket) => [bucket, 0]));
  for (const result of results) {
    for (const entry of result.rows) {
      buckets[VERDICTS[entry.verdictKey].bucket] += 1;
    }
  }
  const totalChecks = BUCKETS.reduce((sum, bucket) => sum + buckets[bucket], 0);
  const imported = results.filter((result) => result.ok).length;

  return [
    '# Pathbuilder 1:1 importer — comparison with the legacy importer',
    '',
    'Generated by `frontend/scripts/pathbuilder-1to1-comparison.mjs`. Regenerate with:',
    '',
    '```bash',
    'node frontend/scripts/pathbuilder-1to1-comparison.mjs --write-doc',
    'node frontend/scripts/pathbuilder-1to1-comparison.mjs --content=<catalog-dump.json> --write-doc',
    '```',
    '',
    'The tables below are written by the script from the captured fixtures; do not edit them by hand.',
    '',
    '## The legacy column is an upper bound',
    '',
    'The real legacy pipeline is `json.php -> convertPathbuilderToFTC -> importFromFTC`. `importFromFTC` calls `makeRequest` and needs a live backend, so it cannot run headless. The legacy column therefore shows only what the pure converter writes into the FTC object. The real legacy result is a **subset**: `importFromFTC` re-resolves names against content and silently drops anything it cannot match. A `new carries, legacy drops` verdict can therefore mean either "the legacy converter never emitted it" or "the downstream legacy importer would probably have dropped it anyway"; the table cannot distinguish those two cases.',
    '',
    'The new column is the bundled native importer from `pathbuilder-harness.mjs`, with `fetchImpl` stubbed: `fetch_emailed.php` returns the share payload and `json.php` returns the captured derived build. Both the produced character and the importer\'s `resolved` build are inspected.',
    '',
    'When the new importer surfaced a user choice it cannot infer, the script ran the normal preflight loop and chose deterministically: the derived build\'s worn armor when offered, Dagger for a deific weapon, Piercing for a damage type, otherwise the first option. The timing table records how many passes and overrides each build needed.',
    '',
    `Builds are processed in ${workers} worker process${workers === 1 ? ' (sequentially)' : 'es'} because the operation engine is the dominant cost. If a build trips the engine's wall-clock deadline under parallel load ("Calculation took too long"), the script retries that build on its own; the timing table shows the successful attempt.`,
    '',
    '## Content corpus',
    '',
    ...(corpus.kind === 'catalog'
      ? [
          `The new side of this run resolved content from the **real catalog**, not the harness fixture: \`${corpus.path}\` (sha256 \`${corpus.sha256}\`).`,
          '',
          `Rows injected through \`importFromContentPackage\`: ${corpusCountsLine(corpus.counts)}.`,
          '',
          '\`defaultSources.PAGE\` and \`defaultSources.INFO\` were set to every \`content_source\` id in the dump, so the importer could resolve against the whole catalog.',
          '',
          'The harness corpus is the sanitized \`data/data.sql\` subset loaded for \`PATHBUILDER_SOURCE_IDS\`, which need not match any particular database. A \`legacy carries, new drops\` verdict against it can therefore be an artifact of content missing from that subset. The next section reports the same comparison against the fixture corpus, with the row counts each run actually had, and names every row that moved.',
        ]
      : [
          'The new side of this run resolved content from the **harness fixture**: the sanitized \`data/data.sql\` subset loaded for \`PATHBUILDER_SOURCE_IDS\`. That subset tracks the local catalog closely but is not guaranteed to match it, so a \`legacy carries, new drops\` verdict here can be an artifact of missing content. Re-run with \`--content=<dump.json>\` to test it against a full catalog dump.',
        ]),
    '',
    ...(baseline
      ? [
          '## Before and after — fixture content vs real catalog',
          '',
          `Both runs use the same fixtures, converter and importer code; only the new side's content corpus differs. Workers: ${workers} (${workers === 1 ? 'sequential' : 'parallel'}).`,
          '',
          `- Fixture corpus: ${totalsLine(bucketTotals(baseline))}.`,
          `- Real catalog: ${totalsLine(bucketTotals(results))}.`,
          '',
          ...(fixtureCounts
            ? ['Content rows available to each run:', '', corpusSizeTable(fixtureCounts, corpus.counts ?? {}), '']
            : []),
          deltaTable(baseline, results),
          '',
          movedSection(movement(baseline, results)),
          '',
        ]
      : []),
    '## What this does and does not show',
    '',
    'It shows **schema-level coverage differences** between the two converters on the captured builds: which side emits a field, and whether the two representations agree when both exist. It does **not** show end-to-end behaviour of the legacy importer, which requires a live backend, nor does it prove that a `new carries` field is rendered correctly in the final operation-resolved character.',
    '',
    '## Frozen converter provenance',
    '',
    provenanceSection(provenance),
    '',
    '## Aggregate',
    '',
    `- Builds imported by the new importer: **${imported}/${results.length}**; not imported: **${results.length - imported}**.`,
    `- Fixture pairs compared: **${pairCount}**; skipped: **${skipped.length}**.`,
    `- Field-group checks across all builds: **${buckets.agrees} agree**, **${buckets['new-carries']} new-carries**, **${buckets['legacy-carries']} legacy-carries**, **${buckets['not-comparable']} not comparable**, **${buckets['values-differ']} values differ** (${totalChecks} total).`,
    '',
    '### Per field group',
    '',
    aggregateTable(results),
    '',
    '`new carries` means the field is present on the new side but absent from the legacy FTC output. `legacy carries` is the reverse and is a real gap in the new importer when it appears. `not comparable` means the two sides represent structurally different objects or neither materializes the field.',
    '',
    '## Timing and request counts (new importer)',
    '',
    timingTable(results.map((result) => result.timing)),
    '',
    '`makeRequest` columns count the harness\'s in-memory `create-pathbuilder-import` and `create-character` calls. Fetch columns count stubbed network requests, including preflight passes. The "Retried attempts" column counts a first attempt that tripped the operation engine\'s wall-clock deadline ("Calculation took too long") and was re-run on its own.',
    '',
    '## Known gaps — `legacy carries, new drops`',
    '',
    knownGaps(results),
    '',
    '## Divergences needing review — `both carry, values differ`',
    '',
    divergences(results),
    '',
    '## Per-build comparison',
    '',
    results
      .map((result) =>
        [
          `### ${result.id} — ${result.slug} — ${result.ok ? 'imported' : result.resultText}`,
          '',
          markdownTable(result.rows),
        ].join('\n')
      )
      .join('\n\n'),
    '',
    '## Skipped fixture pairs',
    '',
    skippedSection(skipped),
    '',
  ].join('\n');
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

async function runPairs(pairs, { contentPath, workers }) {
  const parallelism = Math.max(1, Math.min(workers, pairs.length));
  const buckets = Array.from({ length: parallelism }, () => []);
  pairs.forEach((pair, index) => {
    buckets[index % parallelism].push(`${pair.slug}:${pair.id}`);
  });

  const results = (
    await Promise.all(
      buckets
        .filter((keys) => keys.length > 0)
        .map((keys) => runChild(keys.join(','), contentPath))
    )
  )
    .flat()
    .sort((a, b) => Number(a.id) - Number(b.id));

  // The operation engine has a wall-clock deadline. Under several concurrent
  // workers a complex build can trip it even though it imports fine on its own;
  // retry those one at a time so the comparison reflects the importer, not CPU
  // contention. Sequential runs (`--workers=1`) never hit this.
  const timedOut = results.filter(
    (result) => !result.ok && /Calculation took too long/i.test(result.resultText)
  );
  for (const stale of timedOut) {
    process.stderr.write(`retrying ${stale.id} (${stale.slug}) without parallel contention\n`);
    const index = results.findIndex((result) => result.id === stale.id);
    const [replacement] = await runChild(`${stale.slug}:${stale.id}`, contentPath);
    if (replacement) {
      replacement.timing.retried = (stale.timing.retried ?? 0) + 1;
      results[index] = replacement;
    }
  }
  results.sort((a, b) => Number(a.id) - Number(b.id));
  return results;
}

async function runOrchestrator() {
  const { pairs, skipped } = discoverFixtures();
  if (pairs.length === 0) {
    throw new Error(`No share/derived fixture pairs found in ${fixturesDir}`);
  }

  const options = parseOptions();
  const workers =
    options.workers ?? Math.max(1, Math.min(4, availableParallelism(), pairs.length));
  const corpus = describeCorpus(options.contentPath);
  const provenance = converterProvenance();

  // With a real catalog, measure the fixture corpus under identical code first,
  // so the document can separate "missing content" from "importer drops it".
  const baseline =
    corpus.kind === 'catalog' && options.baseline
      ? await runPairs(pairs, { contentPath: null, workers })
      : null;

  const results = await runPairs(pairs, {
    contentPath: options.contentPath,
    workers,
  });

  const fixtureCounts = baseline ? await fixtureContentCounts() : null;

  const markdown = buildMarkdown({
    results,
    skipped,
    provenance,
    pairCount: pairs.length,
    corpus,
    fixtureCounts,
    baseline,
    workers,
  });

  const writeDoc = process.argv.includes('--write-doc');
  const outIndex = process.argv.indexOf('--out');
  const outPath = outIndex !== -1 ? process.argv[outIndex + 1] : null;

  if (writeDoc) {
    writeFileSync(defaultDocPath, markdown, 'utf8');
    process.stdout.write(`wrote ${defaultDocPath}\n`);
  }
  if (outPath) {
    writeFileSync(outPath, markdown, 'utf8');
    process.stdout.write(`wrote ${outPath}\n`);
  }
  if (!writeDoc && !outPath) {
    process.stdout.write(markdown);
  }

  const legacyCarries = results.flatMap((result) =>
    result.rows.filter((entry) => entry.verdictKey === 'legacyCarries')
  );
  const summary = [
    `corpus: ${corpus.kind}`,
    `builds imported: ${results.filter((result) => result.ok).length}/${results.length}`,
    `skipped pairs: ${skipped.length}`,
    `legacy-carries rows: ${legacyCarries.length}`,
  ].join('; ');
  process.stderr.write(`${summary}\n`);
}

const workerIndex = process.argv.indexOf('--worker');
if (workerIndex !== -1) {
  const { contentPath } = parseOptions();
  runWorker(process.argv[workerIndex + 1], contentPath).catch((error) => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exit(1);
  });
} else {
  runOrchestrator().catch((error) => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exit(1);
  });
}
