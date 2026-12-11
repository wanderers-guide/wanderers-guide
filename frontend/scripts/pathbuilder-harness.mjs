/**
 * Shared fixture harness for the Pathbuilder importer tests.
 *
 * The importer depends on the content store, the operation engine, request
 * helpers, and a handful of UI-only modules. This harness bundles the real
 * importer against deterministic in-memory stand-ins so tests can exercise the
 * complete import pipeline (content resolution, operation engine, 1:1
 * validation, character creation) without Supabase, a browser, or the network.
 *
 * Content rows come from the sanitized `data/data.sql` dump through
 * `readContentRows`, which is the same source the rules tests use. The bundle is
 * built once per harness and reused by every import in a file.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { build, stop } from 'esbuild';

import { readContentRows } from './operation-test-harness.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

/**
 * Content sources needed by the captured party builds. Kept in the same order as
 * the original integration test so the sanitized dump resolves identically.
 */
export const PATHBUILDER_SOURCE_IDS = [
  3, 32, 14, 34, 33, 18, 839, 611, 114, 239, 240, 241, 35, 51, 19, 20, 11, 43, 580, 12,
  420, 730, 36, 9, 21, 37, 818, 203, 38, 7, 22, 23, 731, 17, 852, 853, 859, 867, 146, 185,
  24, 842, 437, 635, 39, 25, 26, 45, 8, 873, 27, 636, 811, 46, 499, 40, 117, 186, 50, 29, 1,
  256, 276, 476, 41, 15, 748, 493, 402, 52, 13, 118, 582, 591, 147, 448, 578, 793, 579, 152,
  42, 840, 590, 172, 44, 28, 47, 48, 318, 171, 30, 16, 581, 838, 49, 85, 400, 305, 31,
];

const TABLE_MAP = {
  ability_block: 'abilityBlocks',
  class: 'classes',
  ancestry: 'ancestries',
  background: 'backgrounds',
  spell: 'spells',
  item: 'items',
  trait: 'traits',
  language: 'languages',
  archetype: 'archetypes',
  versatile_heritage: 'versatileHeritages',
  class_archetype: 'classArchetypes',
  creature: 'creatures',
};

const contentStore = `
let packageContent = {
  abilityBlocks: [], classes: [], ancestries: [], backgrounds: [], spells: [], items: [],
  traits: [], languages: [], archetypes: [], versatileHeritages: [], classArchetypes: [],
  creatures: [], sources: [], defaultSources: { PAGE: [], INFO: [] },
};
export function importFromContentPackage(value) { packageContent = structuredClone(value); }
export function setFixtures() {}
export function getCachedContent(type) {
  const map = {
    'ability-block': 'abilityBlocks',
    class: 'classes',
    ancestry: 'ancestries',
    background: 'backgrounds',
    spell: 'spells',
    item: 'items',
    trait: 'traits',
    language: 'languages',
    archetype: 'archetypes',
    'versatile-heritage': 'versatileHeritages',
    'class-archetype': 'classArchetypes',
    creature: 'creatures',
  };
  return packageContent[map[type]] ?? [];
}
export async function fetchContentById(type, id) {
  return getCachedContent(type).find((row) => row.id === id) ?? null;
}
export async function fetchContent(type, data) {
  let rows = getCachedContent(type);
  if (data?.id !== undefined) {
    const ids = Array.isArray(data.id) ? data.id : [data.id];
    rows = rows.filter((row) => ids.includes(row.id));
  }
  if (Array.isArray(data?.content_sources)) {
    rows = rows.filter((row) => data.content_sources.includes(row.content_source_id));
  }
  if (typeof data?.name === 'string') {
    rows = rows.filter((row) => row.name?.toLowerCase() === data.name.toLowerCase());
  }
  return rows;
}
export async function fetchContentAll(type, requestedSources) {
  const rows = getCachedContent(type);
  return rows.filter((row) =>
    !Array.isArray(requestedSources) ||
    requestedSources.length === 0 ||
    requestedSources.includes(row.content_source_id)
  );
}
export async function fetchTraitByName(name) {
  return getCachedContent('trait').find((row) => row.name.toLowerCase() === name.toLowerCase()) ?? null;
}
export async function fetchArchetypeByDedicationFeat(id) {
  return getCachedContent('archetype').find((row) => row.dedication_feat_id === id) ?? null;
}
export function getDefaultSources(view) { return packageContent.defaultSources?.[view] ?? []; }
export function getDefaultSourcesKey(view) { return getDefaultSources(view).join(','); }
export function defineDefaultSources(view, values) {
  packageContent.defaultSources[view] = values;
  return values;
}
export async function fetchContentPackage() { return structuredClone(packageContent); }
export async function fetchContentSources() { return structuredClone(packageContent.sources ?? []); }
export async function fetchAbilityBlockByName(name) {
  return getCachedContent('ability-block').find((row) => row.name.toLowerCase() === name.toLowerCase()) ?? null;
}
export async function fetchAllPrereqs() { return []; }
export async function fetchCreatureByName() { return null; }
export async function fetchItemByName() { return null; }
export async function fetchLanguageByName() { return null; }
export async function fetchSpellByName() { return null; }
export async function fetchTraits() { return []; }
export async function fetchVersHeritageByHeritage() { return null; }
export async function findRequiredContentSources() {
  return { sourceIds: [], sources: [], newSourceIds: [], newSources: [] };
}
export function getContentFast() { return []; }
export function resetContentStore() {}
export function setContentCacheActor() {}
`;

const notifications =
  'export function showNotification() {} export function hideNotification() {} export function updateNotification() {}';

const creation = `
let itemId = 100000;
export async function createPathbuilderContentSource() {
  return {
    id: 902, created_at: '', user_id: '', name: 'Pathbuilder Custom',
    foundry_id: null, url: null, description: '', operations: [], contact_info: '',
    require_key: false, keys: null, is_published: false, artwork_url: '',
    required_content_sources: [], group: '', meta_data: null,
  };
}
export async function upsertItem(item) { return { ...structuredClone(item), id: ++itemId }; }
export async function upsertSpell(item) { return { ...structuredClone(item), id: ++itemId }; }
export async function deleteContent() { return null; }
export async function upsertAbilityBlock() { return null; }
export async function upsertAncestry() { return null; }
export async function upsertArchetype() { return null; }
export async function upsertBackground() { return null; }
export async function upsertClass() { return null; }
export async function upsertClassArchetype() { return null; }
export async function upsertContent() { return null; }
export async function upsertContentSource() { return null; }
export async function upsertCreature() { return null; }
export async function upsertLanguage() { return null; }
export async function upsertTrait() { return null; }
export async function upsertVersatileHeritage() { return null; }
`;

/**
 * Request stand-in. Also records every endpoint call on
 * `globalThis.__wgPathbuilderTestCalls` so tests can prove that a rejected
 * import never created a character (fail-closed ordering).
 */
const requests = `
let importRowId = 7001;
export async function makeRequest(endpoint, body) {
  const calls = (globalThis.__wgPathbuilderTestCalls ??= {});
  calls[endpoint] = (calls[endpoint] ?? 0) + 1;
  if (endpoint === 'create-pathbuilder-import' && body?.id === -1) return { id: importRowId };
  if (endpoint === 'create-pathbuilder-import') return true;
  if (endpoint === 'create-character') return { ...structuredClone(body), id: 9001 };
  return { ...structuredClone(body), id: body?.id === undefined ? 9001 : body.id };
}
`;

const contentUtils = `
export function toMarkdown(value) { return String(value ?? ''); }
export function toHTML(value) { return String(value ?? ''); }
export function toText(value) { return String(value ?? ''); }
export function isAbilityBlockType(value) {
  return ['action','feat','physical-feature','sense','class-feature','heritage','mode'].includes(value ?? '');
}
export function isActionCost(value) {
  return ['ONE-ACTION','TWO-ACTIONS','THREE-ACTIONS','REACTION','FREE-ACTION',
    'REACTION-OR-ONE-ACTION','ONE-TO-TWO-ACTIONS','ONE-TO-THREE-ACTIONS',
    'TWO-TO-THREE-ACTIONS','TWO-TO-TWO-ROUNDS','TWO-TO-THREE-ROUNDS',
    'THREE-TO-TWO-ROUNDS','THREE-TO-THREE-ROUNDS',null].includes(value);
}
export function convertToContentType(type) {
  if (type === 'hazard') return 'creature';
  if (type === 'cast-spell' || type === 'add-spell') return 'spell';
  if (type === 'inv-item') return 'item';
  return isAbilityBlockType(type) ? 'ability-block' : type;
}
export function getIconFromContentType() { return undefined; }
`;

/**
 * Install the browser globals the bundled Supabase client and Svelte-derived
 * helpers expect. Must run before the bundle is imported.
 */
async function installBrowserShims() {
  globalThis.window = {
    location: { origin: 'http://localhost' },
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = {
    documentElement: { style: {} },
    addEventListener() {},
    removeEventListener() {},
  };
  // Supabase opens a BroadcastChannel for auth; Node's real implementation keeps
  // a referenced MessagePort alive and prevents the test process from exiting.
  globalThis.BroadcastChannel = class TestBroadcastChannel {
    addEventListener() {}
    removeEventListener() {}
    postMessage() {}
    close() {}
  };
  if (typeof globalThis.WebSocket === 'undefined') {
    const { WebSocket } = await import('ws');
    globalThis.WebSocket = WebSocket;
  }
}

/**
 * Build the importer against the sanitized content dump.
 *
 * @param {{ sourceIds?: number[] }} [options]
 * @returns {Promise<{
 *   importer: Record<string, any>,
 *   content: Record<string, any>,
 *   rows: { table: string, row: Record<string, any> }[],
 *   dispose: () => Promise<void>,
 * }>}
 */
export async function createPathbuilderHarness({ sourceIds = PATHBUILDER_SOURCE_IDS } = {}) {
  await installBrowserShims();

  const rows = await readContentRows(
    Object.keys(TABLE_MAP).map((table) => ({ table, sourceIds }))
  );
  const content = Object.fromEntries(Object.values(TABLE_MAP).map((key) => [key, []]));
  for (const { table, row } of rows) {
    content[TABLE_MAP[table]].push(row);
  }
  content.defaultSources = { PAGE: sourceIds, INFO: sourceIds };
  content.sources = sourceIds.map((id) => ({ id }));

  const bundleDir = await mkdtemp(join(tmpdir(), 'wg-pathbuilder-import-'));
  const outfile = join(bundleDir, 'importer.mjs');

  try {
    await build({
      absWorkingDir: root,
      stdin: {
        contents: `
          export { importFromPathbuilderShare, preflightPathbuilderImport, buildCharacter, customEffectOperations, findVersatileHeritageOption, getSpecialSelectionsForOperation } from './src/process/import/pathbuilder/pathbuilder-share-importer.ts';
          export { importFromContentPackage } from '@content/content-store';
        `,
        resolveDir: root,
      },
      outfile,
      bundle: true,
      write: true,
      platform: 'node',
      format: 'esm',
      define: {
        'import.meta.env':
          '{"VITE_ENV":"test","VITE_SUPABASE_URL":"http://localhost:8000","VITE_SUPABASE_KEY":"test-anon-key"}',
      },
      tsconfig: join(root, 'tsconfig.json'),
      plugins: [
        {
          name: 'pathbuilder-import-fixtures',
          setup(pluginBuild) {
            const entries = new Map([
              ['@content/content-store', contentStore],
              ['@content/content-creation', creation],
              ['@requests/request-manager', requests],
              ['@mantine/notifications', notifications],
              ['@content/content-utils', contentUtils],
            ]);
            for (const key of entries.keys()) {
              const filter = new RegExp('^' + key + '$');
              pluginBuild.onResolve({ filter }, (args) => ({
                path: args.path,
                namespace: 'pb-fixture',
              }));
            }
            pluginBuild.onLoad({ filter: /.*/, namespace: 'pb-fixture' }, (args) => {
              const value = entries.get(args.path);
              if (value === undefined) throw new Error('Missing fixture module: ' + args.path);
              return { contents: value, loader: 'ts' };
            });
          },
        },
      ],
    });

    const importer = await import(pathToFileURL(outfile).href);
    importer.importFromContentPackage(content);

    return {
      importer,
      content,
      /** Raw `{ table, row }` entries, for tests that drive the operation engine. */
      rows,
      /**
       * Stop esbuild's shared service and delete the temporary bundle. Safe to
       * call from a `finally` block; idempotent enough for a single test file.
       */
      async dispose() {
        try {
          await stop();
        } finally {
          await rm(bundleDir, { recursive: true, force: true });
        }
      },
    };
  } catch (error) {
    await rm(bundleDir, { recursive: true, force: true });
    throw error;
  }
}
