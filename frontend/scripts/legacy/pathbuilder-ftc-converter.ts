/**
 * FROZEN COPY — for the 1:1 comparison only.
 *
 * `convertPathbuilderToFTC` below is a verbatim copy of the function in
 * `upstream/main:frontend/src/process/import/pathbuilder/import-from-pathbuilder.ts`
 * at commit `f0b01b23c39bd4fea23409e974a413a23e56cd17`. Do not edit, refactor or
 * "improve" it: the point is to keep the legacy behaviour byte-for-byte stable.
 *
 * The wrapper `importFromPathbuilder` / `importFromFTC` is intentionally omitted.
 * `importFromFTC` calls `makeRequest` and needs a live backend, so the legacy
 * pipeline cannot run headless end to end. This module exposes only the pure
 * converter, which is what `frontend/scripts/pathbuilder-1to1-comparison.mjs`
 * runs against the captured `json.php` builds.
 *
 * `lengthenLabels` and the `FTC` interface are copied verbatim from the same
 * commit so this module has no application imports. The comparison script
 * transpiles this file with esbuild at runtime. The only change is the `export`
 * keyword on `convertPathbuilderToFTC` (the original is module-private), so the
 * script can call it; the function body is untouched.
 */

export interface FTC {
  version: '1.0';
  data: {
    class: string | 'RANDOM';
    background: string | 'RANDOM';
    ancestry: string | 'RANDOM';
    name?: string | 'RANDOM';
    level: number;
    experience?: number;
    content_sources: string[] | 'ALL';
    selections: { name: string | 'RANDOM'; level: number }[] | 'RANDOM';
    items: { name: string; level?: number }[];
    coins?: {
      cp?: number;
      sp?: number;
      gp?: number;
      pp?: number;
    };
    spells: { source: string; name: string; rank: number }[];
    conditions: { name: string; value?: string }[];
    hp?: number;
    temp_hp?: number;
    hero_points?: number;
    stamina?: number;
    resolve?: number;
    options?: {
      public?: boolean;
      auto_detect_prerequisites?: boolean;
      auto_heighten_spells?: boolean;
      class_archetypes?: boolean;
      dice_roller?: boolean;
      ignore_bulk_limit?: boolean;
      alternate_ancestry_boosts?: boolean;
      voluntary_flaws?: boolean;
    };
    variants?: {
      ancestry_paragon?: boolean;
      proficiency_without_level?: boolean;
      stamina?: boolean;
      free_archetype?: boolean;
      dual_class?: boolean;
    };
    info?: {
      notes?: string;
      appearance?: string;
      personality?: string;
      alignment?: string;
      beliefs?: string;
      age?: string;
      height?: string;
      weight?: string;
      gender?: string;
      pronouns?: string;
      faction?: string;
      reputation?: number;
      ethnicity?: string;
      nationality?: string;
      birthplace?: string;
      organized_play_id?: string;
    };
    compiled_stats?: {};
    // TODO, Add support for pre-compiled character data for less robust sheets so they can use this.
  };
}

export function lengthenLabels(text: string) {
  const OVERRIDE_CHANGES = {
    Fort: 'Fortitude',

    Str: 'Strength',
    Dex: 'Dexterity',
    Con: 'Constitution',
    Int: 'Intelligence',
    Wis: 'Wisdom',
    Cha: 'Charisma',

    STR: 'Strength',
    DEX: 'Dexterity',
    CON: 'Constitution',
    INT: 'Intelligence',
    WIS: 'Wisdom',
    CHA: 'Charisma',
  };
  let label = text.trim();
  for (const [key, value] of Object.entries(OVERRIDE_CHANGES)) {
    label = label.replace(key, value);
  }
  return label;
}

export function convertPathbuilderToFTC(build: Record<string, any>): FTC {
  function convertAttributes(attributes: string[] | undefined, level: number) {
    return (
      attributes?.map((attr) => {
        return {
          name: lengthenLabels(attr),
          level: level,
        };
      }) ?? []
    );
  }

  function convertFeats(record: [string, null, string, number]) {
    return {
      name: record[0],
      level: record[3],
    };
  }

  function convertLores(record: [string, number]) {
    return {
      name: record[0],
      level: record[1],
    };
  }

  function convertSpells(spellCasters: any[]) {
    let extractedSpells: { name: string; rank: number; source: string }[] = [];

    for (const caster of spellCasters) {
      // Extract from 'spells'
      for (const spell of caster.spells) {
        spell.list.forEach((spellName: string) => {
          extractedSpells.push({ name: spellName, rank: spell.spellLevel, source: caster.name });
        });
      }
      // Extract from 'prepared'
      for (const prepared of caster.prepared) {
        prepared.list.forEach((spellName: string) => {
          extractedSpells.push({ name: spellName, rank: prepared.spellLevel, source: caster.name });
        });
      }
    }

    return extractedSpells;
  }

  const ftc = {
    version: '1.0',
    data: {
      class: build.class,
      background: build.background,
      ancestry: build.ancestry,
      name: build.name,
      level: build.level,
      experience: 0,
      content_sources: 'ALL',
      selections: [
        ...convertAttributes(build.abilities.breakdown.ancestryFree, 1),
        ...convertAttributes(build.abilities.breakdown.ancestryBoosts, 1),
        ...convertAttributes(build.abilities.breakdown.backgroundBoosts, 1),
        ...convertAttributes(build.abilities.breakdown.classBoosts, 1),
        ...convertAttributes(build.abilities.breakdown.mapLevelledBoosts['1'], 1),
        ...convertAttributes(build.abilities.breakdown.mapLevelledBoosts['5'], 5),
        ...convertAttributes(build.abilities.breakdown.mapLevelledBoosts['10'], 10),
        ...convertAttributes(build.abilities.breakdown.mapLevelledBoosts['15'], 15),
        ...convertAttributes(build.abilities.breakdown.mapLevelledBoosts['20'], 20),
        ...build.feats.map(convertFeats),
        ...build.lores.map(convertLores),
        {
          name: build.heritage,
          level: 1,
        },
      ],
      items: [
        ...build.equipment.map((data: [string, number, string, string]) => {
          return {
            name: data[0],
            level: data[1],
          };
        }),
        ...build.weapons.map((data: Record<string, any>) => {
          return {
            name: data.name,
            level: undefined,
          };
        }),
        ...build.armor.map((data: Record<string, any>) => {
          return {
            name: data.name,
            level: undefined,
          };
        }),
      ],
      coins: {
        cp: build.money.cp,
        sp: build.money.sp,
        gp: build.money.gp,
        pp: build.money.pp,
      },
      spells: convertSpells(build.spellCasters),
      conditions: [],
      hp: undefined,
      temp_hp: undefined,
      hero_points: undefined,
      stamina: undefined,
      resolve: undefined,
      info: {
        notes: undefined,
        appearance: undefined,
        personality: undefined,
        alignment: build.alignment,
        beliefs: build.deity,
        age: build.age,
        height: undefined,
        weight: undefined,
        gender: build.gender,
        pronouns: undefined,
        faction: undefined,
        reputation: undefined,
        ethnicity: undefined,
        nationality: undefined,
        birthplace: undefined,
        organized_play_id: undefined,
      },
    },
  } satisfies FTC;

  return ftc;
}
