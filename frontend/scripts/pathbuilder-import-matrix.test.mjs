import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  parseFeatValue,
  resolveBackgroundBoosts,
  resolveCompanions,
  resolveTrainedSkills,
} from '../src/process/import/pathbuilder/pathbuilder-resolve.ts';
import { findPathbuilderMatch } from '../src/process/import/pathbuilder/pathbuilder-aliases.ts';

/**
 * Fast matrix coverage for the pure resolver paths that the real-import tests
 * exercise end to end. These cases target the regressions found in party
 * builds: suffix-encoded feat/skill slots, remastered trainings, companion
 * types, and duplicate reprints.
 */

test('feat-slot suffixes are decoded as level + selector index', () => {
  const choices = {
    'Free Archetype 41': ['Thievery'],
    'Free Archetype 102': ['Stealth'],
    'Free Archetype 142': ['Deception'],
    'Ancestry Paragon 7a': ['Society'],
    'standardSelection': ['Occultism'],
  };
  assert.deepEqual(resolveTrainedSkills(undefined, choices, 20), [
    { level: 1, skill: 'Occultism' },
    { level: 4, skill: 'Thievery' },
    { level: 7, skill: 'Society' },
    { level: 10, skill: 'Stealth' },
    { level: 14, skill: 'Deception' },
  ]);
});

test('trainings above the character level are dropped', () => {
  assert.deepEqual(
    resolveTrainedSkills(
      undefined,
      {
        'Free Archetype 102': ['Stealth'],
        'Free Archetype 142': ['Deception'],
        sourceIntelligenceBoost17: ['Medicine'],
      },
      7
    ),
    []
  );
});

test('Int-granted trainings are routed to level 1 only when earned', () => {
  assert.deepEqual(
    resolveTrainedSkills(
      undefined,
      {
        sourceIntelligenceBoost7: ['Occultism'],
        sourceIntelligenceBoost17: ['Medicine'],
      },
      7
    ),
    [{ level: 1, skill: 'Occultism' }]
  );
});

test('duplicate trained-skill entries collapse without losing the level', () => {
  assert.deepEqual(
    resolveTrainedSkills(
      undefined,
      {
        'Free Archetype 41': ['Thievery'],
        'Free Archetype 42': ['Thievery'],
      },
      7
    ),
    [{ level: 4, skill: 'Thievery' }]
  );
});

test('every companion kind resolves to a WG template', () => {
  const unresolved = [];
  const companions = resolveCompanions(
    {
      familiar: {
        petType: 1,
        petName: 'Familiar',
        nickname: 'Katsune',
        characterLevel: 7,
        hashMapSelectedFamiliarAbilities: { a: 'Scent' },
      },
      eidolon: {
        petType: 2,
        petName: 'Anger Phantom Eidolon',
        hashMapEidolonAttacks: { 0: { attackAbilityRef: 1 } },
      },
      badger: {
        petName: 'Badger',
        specificGainedLevel: 2,
      },
    },
    7,
    unresolved
  );
  assert.deepEqual(
    companions.map((companion) => ({
      kind: companion.kind,
      name: companion.name,
      templateName: companion.templateName,
      level: companion.level,
      primaryAttribute: companion.primaryAttribute,
    })),
    [
      {
        kind: 'familiar',
        name: 'Katsune',
        templateName: 'Generic Familiar',
        level: 7,
        primaryAttribute: undefined,
      },
      {
        kind: 'eidolon',
        name: 'Anger Phantom Eidolon',
        templateName: 'Anger Phantom Eidolon',
        level: -100,
        primaryAttribute: 'Dexterity',
      },
      {
        kind: 'animal-companion',
        name: 'Badger',
        templateName: 'Badger',
        level: -100,
        primaryAttribute: undefined,
      },
    ]
  );
  assert.equal(unresolved.length, 0);
});

test('duplicate companion slots collapse and future companions are skipped', () => {
  const unresolved = [];
  const companions = resolveCompanions(
    {
      'Free Archetype 2': { petName: 'Badger', specificGainedLevel: 2 },
      'Summoner Feat 12': { petName: 'Badger', specificGainedLevel: 12 },
    },
    7,
    unresolved
  );
  assert.deepEqual(
    companions.map((companion) => companion.name),
    ['Badger']
  );
  assert.equal(unresolved.length, 0);
});

test('unknown pet types stay non-blocking warnings', () => {
  const unresolved = [];
  assert.deepEqual(
    resolveCompanions({ pet: { petType: 9, petName: 'Mystery Pet' } }, 7, unresolved),
    []
  );
  assert.equal(unresolved.length, 1);
  assert.equal(unresolved[0].kind, 'companion-warning');
  assert.match(unresolved[0].reason, /Mystery Pet/);
});

test('background boosts merge the derived fixed choice without duplicates', () => {
  assert.deepEqual(resolveBackgroundBoosts(1, undefined, [], ['dex', 'str']), [
    { level: 1, ability: 'dex', origin: 'background' },
    { level: 1, ability: 'str', origin: 'background' },
  ]);
  assert.deepEqual(resolveBackgroundBoosts(1, 0, [], ['dex']), [
    { level: 1, ability: 'dex', origin: 'background' },
    { level: 1, ability: 'str', origin: 'background' },
  ]);
});

test('multi-underscore qualifiers keep the full feat name', () => {
  assert.deepEqual(parseFeatValue('ARCHETYPE_VEIL_DANCER_Veil Dancer Dedication'), {
    category: 'ARCHETYPE',
    qualifier: 'VEIL_DANCER',
    name: 'Veil Dancer Dedication',
  });
  assert.deepEqual(parseFeatValue('ARCHETYPE_POISONER_Poison Weapon'), {
    category: 'ARCHETYPE',
    qualifier: 'POISONER',
    name: 'Poison Weapon',
  });
  assert.deepEqual(parseFeatValue('GENERAL_Toughness'), {
    category: 'GENERAL',
    name: 'Toughness',
  });
});

test('alias lookup prefers exact names, resolves reprints, and fails ambiguity', () => {
  const entries = (...names) => names.map((name) => ({ name }));
  const resolve = (requested, names) =>
    findPathbuilderMatch('feat', requested, entries(...names), (entry) => entry.name)?.name;

  assert.equal(
    resolve('Magic Missile', ['Magic Missile', 'Force Barrage']),
    'Magic Missile'
  );
  assert.equal(
    resolve('Cognitive Crossover', [
      "Kreighton's Cognitive Crossover",
      "Kreighton's Cognitive Crossover",
    ]),
    "Kreighton's Cognitive Crossover"
  );
  assert.equal(
    resolve('Stance Savant', ['Opening Stance', 'Reflexive Stance']),
    undefined
  );
  assert.equal(
    resolve('Eidolon\'s Opportunity', ['Eidolon\'s Retort']),
    "Eidolon's Retort"
  );
});
