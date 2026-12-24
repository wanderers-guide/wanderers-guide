import {
  fetchArchetypeByDedicationFeat,
  fetchContentAll,
  fetchContentById,
  fetchTraitByName,
  getDefaultSources,
} from '@content/content-store';
import {
  AbilityBlock,
  AbilityBlockType,
  ContentType,
  Item,
  Language,
  LivingEntity,
  Spell,
  Trait,
} from '@schemas/content';
import {
  Operation,
  OperationAddBonusToValue,
  OperationAdjValue,
  OperationConditional,
  OperationCreateValue,
  OperationDefineCastingSource,
  OperationGiveAbilityBlock,
  OperationGiveItem,
  OperationGiveLanguage,
  OperationGiveSpell,
  OperationGiveSpellSlot,
  OperationGiveTrait,
  OperationInjectSelectOption,
  OperationRemoveAbilityBlock,
  OperationRemoveLanguage,
  OperationRemoveSpell,
  OperationSelect,
  OperationSelectFilters,
  OperationSelectFiltersAbilityBlock,
  OperationSelectFiltersAdjValue,
  OperationSelectFiltersLanguage,
  OperationSelectFiltersSpell,
  OperationSelectFiltersSpellSchema,
  OperationSelectFiltersTrait,
  OperationSelectOption,
  OperationSelectOptionAbilityBlock,
  OperationSelectOptionAdjValue,
  OperationSelectOptionCustom,
  OperationSelectOptionLanguage,
  OperationSelectOptionSpell,
  OperationSelectOptionType,
  OperationSetValue,
  OperationType,
  OperationInjectText,
  OperationBindValue,
  OperationSendNotification,
  OperationResult,
  InjectedSelectOption,
} from '@schemas/operations';
import { ProficiencyValue, StoreID, Variable, VariableListStr, VariableProf, VariableValue } from '@schemas/variables';
import { hasArchetypeClassFeatTraits, hasTraitType } from '@utils/traits';
import {
  getAllAncestryTraitVariables,
  getAllArchetypeTraitVariables,
  getAllArmorGroupVariables,
  getAllAttributeVariables,
  getAllClassTraitVariables,
  getAllSkillVariables,
  getAllWeaponGroupVariables,
  getSkillEffectContext,
  getSkillSelectionPreview,
  getVariable,
} from '@variables/variable-manager';
import {
  compileExpressions,
  compileProficiencyType,
  isProficiencyTypeGreaterOrEqual,
  labelToVariable,
  variableToLabel,
} from '@variables/variable-utils';
import { isAbilityBlockVisible, isSpellVisible, isTraitVisible } from '@content/content-hidden';
import { isTruthy } from '@utils/type-fixing';
import { escapeRegExp, isNumber, intersection } from 'lodash-es';
import { throwError } from '@utils/error-handling';
import { GenericData } from '@schemas/index';
import { getRootSelection, resolveSelectionNode, SelectionTreeNode } from './selection-tree';
import { applyCustomSelectionRules } from './custom-selection-rules';
import {
  getDatabaseSpells,
  getDailyPreparation,
  getDailySpellChoiceId,
  getDailySpellRank,
} from './database-spell-context';
import { isCantrip, isNormalSpell } from '@spells/spell-utils';

/** A rank pair is resolved only against current siblings beneath this exact saved owner. */
export type SpellSelectionOwner = { node: SelectionTreeNode | undefined; operations: Operation[]; path?: string };

export function createDefaultOperation<T = Operation>(type: OperationType): T {
  if (type === 'giveAbilityBlock') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        type: 'feat',
        abilityBlockId: -1,
      },
    } satisfies OperationGiveAbilityBlock as T;
  } else if (type === 'adjValue') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        variable: '',
        value: 0,
      },
    } satisfies OperationAdjValue as T;
  } else if (type === 'addBonusToValue') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        variable: '',
        value: undefined,
        type: undefined,
        text: '',
      },
    } satisfies OperationAddBonusToValue as T;
  } else if (type === 'setValue') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        variable: '',
        value: false,
      },
    } satisfies OperationSetValue as T;
  } else if (type === 'bindValue') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        variable: '',
        value: {
          storeId: '',
          variable: '',
        },
      },
    } satisfies OperationBindValue as T;
  } else if (type === 'createValue') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        variable: '',
        value: '',
        type: 'str',
      },
    } satisfies OperationCreateValue as T;
  } else if (type === 'conditional') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        conditions: [],
        trueOperations: undefined,
        falseOperations: undefined,
      },
    } satisfies OperationConditional as T;
  } else if (type === 'select') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        title: '',
        description: '',
        modeType: 'PREDEFINED',
        optionType: 'ABILITY_BLOCK',
        optionsPredefined: [],
        optionsFilters: undefined,
        // {
        //   id: crypto.randomUUID(),
        //   type: 'ABILITY_BLOCK',
        //   level: {
        //     min: undefined,
        //     max: undefined,
        //   },
        //   traits: undefined,
        // },
      },
    } satisfies OperationSelect as T;
  } else if (type === 'giveSpell') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        spellId: -1,
        type: 'NORMAL',
      },
    } satisfies OperationGiveSpell as T;
  } else if (type === 'giveSpellSlot') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        castingSource: '',
        slots: [],
      },
    } satisfies OperationGiveSpellSlot as T;
  } else if (type === 'defineCastingSource') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        variable: 'CASTING_SOURCES',
        value: ':::-:::ARCANE:::ATTRIBUTE_STR',
      },
    } satisfies OperationDefineCastingSource as T;
  } else if (type === 'injectSelectOption') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        variable: 'INJECT_SELECT_OPTIONS',
        value: '',
      },
    } satisfies OperationInjectSelectOption as T;
  } else if (type === 'injectText') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        type: 'feat',
        id: -1,
        text: '',
      },
    } satisfies OperationInjectText as T;
  } else if (type === 'sendNotification') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        title: '',
        message: '',
        color: '',
      },
    } satisfies OperationSendNotification as T;
  } else if (type === 'removeAbilityBlock') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        type: 'feat',
        abilityBlockId: -1,
      },
    } satisfies OperationRemoveAbilityBlock as T;
  } else if (type === 'removeSpell') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        spellId: -1,
      },
    } satisfies OperationRemoveSpell as T;
  } else if (type === 'giveLanguage') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        languageId: -1,
      },
    } satisfies OperationGiveLanguage as T;
  } else if (type === 'removeLanguage') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        languageId: -1,
      },
    } satisfies OperationRemoveLanguage as T;
  } else if (type === 'giveItem') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        itemId: -1,
      },
    } satisfies OperationGiveItem as T;
  } else if (type === 'giveTrait') {
    return {
      id: crypto.randomUUID(),
      type: type,
      data: {
        traitId: -1,
      },
    } satisfies OperationGiveTrait as T;
  } else {
    throw new Error(`Unknown operation type: ${type}`);
  }
}

export const hasOperationSelection = (result: OperationResult) => {
  if (result?.selection) return true;
  for (const subResult of result?.result?.results ?? []) {
    if (hasOperationSelection(subResult)) return true;
  }
  return false;
};

/** Resolve the single custom choice used by a builder's content preview. */
export function getSelectedCustomOption(
  entity: LivingEntity | null,
  op: Operation
): OperationSelectOptionCustom | null {
  if (op.type !== 'select' || op.data.modeType !== 'PREDEFINED' || op.data.optionType !== 'CUSTOM') return null;
  const selection = Object.entries(entity?.operation_data?.selections ?? {}).find(([key]) => key.endsWith(`_${op.id}`));
  return (
    (op.data.optionsPredefined ?? []).find(
      (option): option is OperationSelectOptionCustom => option.type === 'CUSTOM' && option.id === selection?.[1]
    ) ?? null
  );
}

/** Resolve every saved occurrence of a selection, such as Anvil Dwarf's two crafting specialties. */
export async function getSelectedOptions(entity: LivingEntity | null, op: OperationSelect): Promise<ObjectWithUUID[]> {
  const entries = Object.entries(entity?.operation_data?.selections ?? {});
  let selections: string[];
  const skillChoice = op.data.skillChoice;
  if (skillChoice) {
    const ids = new Set([skillChoice.id, ...(skillChoice.previousIds ?? [])]);
    const owners = new Map<string, SelectionTreeNode>();
    for (const [path, value] of entries) {
      const split = path.lastIndexOf('_');
      if (split < 0) continue;
      const id = path.slice(split + 1);
      if (!ids.has(id)) continue;
      const pathPrefix = path.slice(0, split);
      const owner = owners.get(pathPrefix) ?? { value: null, children: {} };
      owner.children[id] = { value, children: {} };
      owners.set(pathPrefix, owner);
    }
    selections = [...owners.values()].map((owner) => resolveSelectionNode(owner, op).node?.value).filter(isTruthy);
  } else {
    selections = entries.filter(([key]) => key.endsWith(`_${op.id}`)).map(([, value]) => value);
  }
  if (selections.length === 0) return [];
  let options: ObjectWithUUID[];
  if (op.data.modeType === 'PREDEFINED') {
    options = await determinePredefinedSelectionList(
      'CHARACTER',
      op.id,
      op.data.optionType,
      op.data.optionsPredefined ?? []
    );
  } else if (op.data.optionType === 'ADJ_VALUE') {
    options = op.data.optionsFilters
      ? await determineFilteredSelectionList('CHARACTER', op.id, op.data.optionsFilters)
      : [];
  } else {
    // A selected feat can be excluded from its original picker after it is owned. Resolve it from the catalog.
    const type = op.data.optionType.toLowerCase().replace('_', '-') as ContentType;
    options = (await fetchContentAll(type, getDefaultSources('PAGE'))).map((option) => ({
      ...option,
      _select_uuid: String(option.id),
      _content_type: type,
    }));
  }
  return applySkillChoiceIdentity(op, options).filter((option) => selections.includes(option._select_uuid));
}

/** A predefined skill's saved value identifies the skill rather than its adjustment operation. */
export function applySkillChoiceIdentity(op: OperationSelect, options: ObjectWithUUID[]): ObjectWithUUID[] {
  if (!op.data.skillChoice || op.data.modeType !== 'PREDEFINED') return options;
  return options.map((option) => (option.variable ? { ...option, _select_uuid: option.variable } : option));
}

export function convertKeyToBasePrefix(key: string, id?: number): string {
  const mapping: { [key: string]: string } = {
    ancestryResults: `ancestry`,
    ancestrySectionResults: `ancestry-section-${id}`,
    backgroundResults: `background`,
    characterResults: `character`,
    class2Results: `class-2`,
    classResults: `class`,
    classFeatureResults: `class-feature-${id}`,
    contentSourceResults: `content-source-${id}`,
    itemResults: `item-${id}`,
    creatureResults: `creature`,
    abilityResults: `ability-${id}`,
  };
  if (mapping[key]) {
    return mapping[key];
  } else {
    throwError(`Unknown key: ${key}`);
    return '';
  }
}

export interface ObjectWithUUID {
  [key: string]: any;
  _select_uuid: string;
  _content_type: ContentType;
  _meta_data?: Record<string, any>;
}

export function sortObjectByName(a: ObjectWithUUID, b: ObjectWithUUID) {
  const aName = a.name?.toLowerCase();
  const bName = b.name?.toLowerCase();
  if (aName < bName) {
    return -1;
  } else if (aName > bName) {
    return 1;
  } else {
    return 0;
  }
}

export async function determineFilteredSelectionList(
  id: StoreID,
  operationUUID: string,
  filters: OperationSelectFilters,
  owner?: SpellSelectionOwner
): Promise<ObjectWithUUID[]> {
  if (filters.type === 'ABILITY_BLOCK') {
    return await getAbilityBlockList(id, operationUUID, filters);
  } else if (filters.type === 'SPELL') {
    return await getSpellList(id, operationUUID, filters, owner);
  } else if (filters.type === 'LANGUAGE') {
    return await getLanguageList(id, operationUUID, filters);
  } else if (filters.type === 'TRAIT') {
    return await getTraitList(id, operationUUID, filters);
  } else if (filters.type === 'ADJ_VALUE') {
    return await getAdjValueList(id, operationUUID, filters);
  }
  return [];
}

/**
 * Resolves a level filter bound that may be a fixed number or a variable expression string.
 * Expression strings (e.g. `{{LEVEL}}` or `{{LEVEL/2}}`) are compiled against the given store
 * at selection time, so the bound tracks the character's current level — needed for retrain-style
 * selections (SF2e Adaptive Talent / In Another Life) and "max half your level" class archetype feats.
 * @param id - Variable store ID to resolve expressions against
 * @param bound - The stored filter bound (number, expression string, null, or undefined)
 * @returns The numeric bound, or undefined if no usable bound could be resolved
 */
function resolveLevelFilterBound(id: StoreID, bound: number | string | null | undefined): number | null | undefined {
  if (typeof bound !== 'string') {
    // Numbers pass through; null is preserved to keep legacy comparison behavior unchanged
    return bound;
  }
  const compiled = compileExpressions(id, bound.trim(), true);
  const value = parseInt(compiled ?? '');
  if (isNaN(value)) {
    // A broken expression shouldn't lock the selection — fail open with no cap
    console.warn(`Could not resolve level filter expression: ${bound}`);
    return undefined;
  }
  return value;
}

// War of Immortals playtest Skill Feat slots at levels 2 and 4 omitted the feat subtype.
const PLAYTEST_SKILL_FEAT_SELECTIONS: ReadonlySet<string> = new Set([
  '3e4e1518-0cb5-400a-b8cd-9bbb1740d647',
  '23e8a394-f33a-48f5-b773-db9c00c6c2af',
]);

/** Use the same subtype for eligibility and the builder toolbar, even when the slot is empty. */
export function getSelectionAbilityBlockType(
  operationId: string,
  filters: OperationSelectFiltersAbilityBlock
): AbilityBlockType | undefined {
  return filters.abilityBlockType ?? (PLAYTEST_SKILL_FEAT_SELECTIONS.has(operationId) ? 'feat' : undefined);
}

async function getAbilityBlockList(id: StoreID, operationUUID: string, filters: OperationSelectFiltersAbilityBlock) {
  let abilityBlocks = await fetchContentAll<AbilityBlock>('ability-block', getDefaultSources('PAGE'));

  abilityBlocks = abilityBlocks.filter((ab) => ab.type !== 'feat' || isAbilityBlockVisible(id, ab));

  const abilityBlockType = getSelectionAbilityBlockType(operationUUID, filters);
  if (abilityBlockType !== undefined) {
    abilityBlocks = abilityBlocks.filter((ab) => ab.type === abilityBlockType);
  }

  if (filters.level.min !== undefined) {
    abilityBlocks = abilityBlocks.filter((ab) => ab.level !== null && ab.level >= filters.level.min!);
  }
  const maxLevel = resolveLevelFilterBound(id, filters.level.max);
  if (maxLevel !== undefined) {
    abilityBlocks = abilityBlocks.filter((ab) => ab.level !== null && ab.level <= maxLevel!);
  }

  if (filters.skill) {
    // Match by the ability block's tagged skills (meta_data.skill) or, since most feats aren't
    // tagged, by its prerequisites mentioning the skill (e.g. "trained in Computers").
    const skillVariable = labelToVariable(filters.skill);
    const skillRegex = new RegExp(`\\b${escapeRegExp(filters.skill.trim())}\\b`, 'i');
    abilityBlocks = abilityBlocks.filter((ab) => {
      const taggedSkills = ab.meta_data?.skill
        ? Array.isArray(ab.meta_data.skill)
          ? ab.meta_data.skill
          : [ab.meta_data.skill]
        : [];
      if (taggedSkills.some((s) => labelToVariable(s) === skillVariable)) {
        return true;
      }
      return (ab.prerequisites ?? []).some((prereq) => skillRegex.test(prereq));
    });
  }

  let requiredTraitIds: number[] = [];
  if (filters.traits !== undefined) {
    const tDatas = await Promise.all(
      filters.traits.map((t) =>
        // If it's a number, it's a trait id, otherwise it's a trait name
        isNumber(t) ? t : fetchTraitByName(t)
      )
    );
    requiredTraitIds = tDatas.map((t) => (isNumber(t) ? t : t?.id)).filter(isTruthy);

    // Filter out ability blocks that don't have all the traits
    abilityBlocks = abilityBlocks.filter((ab) => {
      if (!ab.traits && requiredTraitIds.length > 0) {
        return false;
      }
      if (
        (!ab.traits && requiredTraitIds.length === 0) ||
        (ab.traits && ab.traits.length === 0 && requiredTraitIds.length === 0)
      ) {
        return true;
      }
      const inter = intersection(ab.traits ?? [], requiredTraitIds);
      return inter.length === requiredTraitIds.length;
    });
  }

  if (filters.excludedTraits?.length) {
    const traitRows = await Promise.all(
      filters.excludedTraits.map((trait) => (isNumber(trait) ? trait : fetchTraitByName(trait)))
    );
    const excludedTraitIds = traitRows.map((trait) => (isNumber(trait) ? trait : trait?.id)).filter(isTruthy);
    abilityBlocks = abilityBlocks.filter(
      (abilityBlock) => intersection(abilityBlock.traits ?? [], excludedTraitIds).length === 0
    );
  }

  if (filters.isFromAncestry) {
    const traitIds = getAllAncestryTraitVariables(id).map((v) => v.value);
    abilityBlocks = abilityBlocks.filter((ab) => {
      // Universal ancestry feats use WG's existing All Ancestries trait. This must
      // not broaden heritage, action, or other selections that share this origin filter.
      return (
        (ab.type === 'feat' && hasTraitType('ALL-ANCESTRIES', ab.traits ?? undefined)) ||
        intersection(ab.traits ?? [], traitIds).length > 0
      );
    });
  }
  if (filters.isFromClass) {
    const traitIds = getAllClassTraitVariables(id).map((v) => v.value);
    abilityBlocks = abilityBlocks.filter((ab) => intersection(ab.traits ?? [], traitIds).length > 0);
  }
  if (filters.isFromArchetype) {
    const traitIds = getAllArchetypeTraitVariables(id).map((v) => v.value);
    const selectsSkillFeats = hasTraitType('SKILL', requiredTraitIds);
    abilityBlocks = abilityBlocks.filter((ab) => {
      // Free Archetype grants class-feat choices. Explicit Skill filters still select
      // archetype skill feats, and non-feat origin filters retain their existing meaning.
      if (ab.type === 'feat' && !selectsSkillFeats) return hasArchetypeClassFeatTraits(ab.traits, traitIds);
      return intersection(ab.traits ?? [], traitIds).length > 0;
    });
  }

  return abilityBlocks.map((ab) => {
    return {
      ...ab,
      _select_uuid: `${ab.id}`,
      _content_type: 'ability-block' as ContentType,
    };
  });
}

/** Resolve a spell tradition from the patron selected before conditional casting-source grants run. */
async function getTraditionFromSelection(key: string, castingSource: string): Promise<string | null> {
  let node: SelectionTreeNode | undefined = getRootSelection();
  for (const segment of key.split('_')) node = node?.children[segment];
  const selectedId = Number(node?.value);
  if (!Number.isSafeInteger(selectedId) || selectedId <= 0) return null;
  const abilityBlock = await fetchContentById<AbilityBlock>('ability-block', selectedId);
  if (!abilityBlock) return null;

  const traditions = new Set<string>();
  const collect = (operations: Operation[]): void => {
    for (const operation of operations) {
      if (operation.type === 'defineCastingSource') {
        if (typeof operation.data.value !== 'string') continue;
        const [name, , tradition] = operation.data.value.split(':::');
        if (name === castingSource && ['ARCANE', 'DIVINE', 'OCCULT', 'PRIMAL'].includes(tradition)) {
          traditions.add(tradition);
        }
      } else if (operation.type === 'conditional') {
        collect(operation.data.trueOperations ?? []);
        collect(operation.data.falseOperations ?? []);
      }
    }
  };
  collect(abilityBlock.operations ?? []);
  return traditions.size === 1 ? [...traditions][0] : null;
}

async function getSpellList(
  id: StoreID,
  operationUUID: string,
  filters: OperationSelectFiltersSpell,
  owner?: SpellSelectionOwner
) {
  if (
    (filters.knownSpellSource !== undefined ||
      filters.distinctRankFromSelections !== undefined ||
      filters.dailyPreparation !== undefined) &&
    !OperationSelectFiltersSpellSchema.safeParse(filters).success
  )
    return [];
  let spells = await fetchContentAll<Spell>('spell', getDefaultSources('PAGE'));

  spells = spells.filter((spell) => isSpellVisible(filters.knownSpellSource === undefined ? 'CHARACTER' : id, spell));

  if (filters.knownSpellSource !== undefined) {
    spells = getDatabaseSpells(id, filters.knownSpellSource, spells).filter(isNormalSpell);
  }

  if (filters.dailyPreparation) {
    spells = spells.filter((spell) => getDailySpellRank(id, filters.knownSpellSource!, spell) !== undefined);
  }
  const selectionRank = (spell: Spell): number => {
    if (!filters.dailyPreparation) return spell.rank;
    if (
      isCantrip(spell) &&
      owner?.path !== undefined &&
      owner.node?.children[operationUUID]?.value ===
        getDailySpellChoiceId(
          id,
          filters.knownSpellSource!,
          `${owner.path}/${operationUUID}`,
          spell,
          filters.level.min!
        )
    ) {
      // Automatic heightening does not expire this owner's current-day cantrip choice.
      return filters.level.min!;
    }
    return getDailySpellRank(id, filters.knownSpellSource!, spell)!;
  };

  if (filters.rarity !== undefined) {
    spells = spells.filter((spell) => spell.rarity === filters.rarity);
  }

  if (filters.level.min !== undefined) {
    spells = spells.filter((spell) => selectionRank(spell) >= filters.level.min!);
  }
  if (filters.level.max !== undefined) {
    spells = spells.filter((spell) => selectionRank(spell) <= filters.level.max!);
  }
  if (filters.traits !== undefined) {
    const tDatas = await Promise.all(
      filters.traits.map((t) =>
        // If it's a number, it's a trait id, otherwise it's a legacy trait name
        isNumber(t) ? t : fetchTraitByName(t)
      )
    );
    const traitIds = tDatas.map((t) => (isNumber(t) ? t : t?.id)).filter(isTruthy);

    // Filter out spells that don't have all the traits
    spells = spells.filter((spell) => {
      if (!spell.traits && traitIds.length > 0) {
        return false;
      }
      if (
        (!spell.traits && traitIds.length === 0) ||
        (spell.traits && spell.traits.length === 0 && traitIds.length === 0)
      ) {
        return true;
      }
      const inter = intersection(spell.traits ?? [], traitIds);
      return inter.length === traitIds.length;
    });
  }
  if (filters.traditions !== undefined) {
    spells = spells.filter((spell) => {
      const inter = intersection(
        spell.traditions.map((t) => t.toUpperCase()),
        (filters.traditions ?? []).map((t) => t.toUpperCase())
      );
      return inter.length === filters.traditions!.length;
    });
  }

  if (filters.traditionFromSelection !== undefined) {
    const { key, castingSource } = filters.traditionFromSelection;
    const tradition = await getTraditionFromSelection(key, castingSource);
    if (!tradition) return [];
    spells = spells.filter((spell) => spell.traditions.some((entry) => entry.toUpperCase() === tradition));
  }

  if (filters.distinctRankFromSelections !== undefined) {
    const siblingId: string | undefined = filters.distinctRankFromSelections[0];
    const siblings: OperationSelect[] = (owner?.operations ?? []).filter(
      (operation): operation is OperationSelect => operation.type === 'select' && operation.id === siblingId
    );
    const earlier: OperationSelect | undefined = siblings[0];
    const siblingFilter = earlier?.data.optionsFilters;
    // Unsupported, forward, repeated or cross-source references never broaden a database choice.
    if (
      !owner ||
      siblings.length !== 1 ||
      !earlier ||
      !siblingFilter ||
      siblingFilter.type !== 'SPELL' ||
      earlier.data.optionType !== 'SPELL' ||
      earlier.data.modeType !== 'FILTERED' ||
      siblingFilter.knownSpellSource !== filters.knownSpellSource ||
      siblingFilter.distinctRankFromSelections !== undefined ||
      filters.knownSpellSource === undefined ||
      filters.distinctRankFromSelections.length !== 1 ||
      owner.operations.indexOf(earlier) >= owner.operations.findIndex((operation) => operation.id === operationUUID)
    ) {
      return [];
    }
    const siblingOptions = await getSpellList(id, earlier.id, siblingFilter, owner);
    const selected = siblingOptions.find((option) => option._select_uuid === owner.node?.children[earlier.id]?.value);
    if (selected) spells = spells.filter((spell) => spell.rank !== selected.rank);
  }

  return spells.flatMap((spell) => {
    const preparation = getDailyPreparation(id);
    const identity = filters.dailyPreparation
      ? owner?.path === undefined
        ? undefined
        : getDailySpellChoiceId(
            id,
            filters.knownSpellSource!,
            `${owner.path}/${operationUUID}`,
            spell,
            filters.level.min!
          )
      : filters.knownSpellSource === undefined
        ? `${spell.id}`
        : `${spell.id}:${spell.rank}`;
    if (identity === undefined) return [];
    return {
      ...spell,
      _select_uuid: identity,
      _content_type: 'spell' as ContentType,
      _meta_data: {
        ...filters.spellData,
        ...(filters.knownSpellSource === undefined ? {} : { rank: spell.rank }),
        ...(filters.dailyPreparation ? { dailyPreparation: true, preparation } : {}),
      },
    };
  });
}

async function getLanguageList(id: StoreID, operationUUID: string, filters: OperationSelectFiltersLanguage) {
  let languages = await fetchContentAll<Language>('language', getDefaultSources('PAGE'));

  if (filters.rarity) {
    languages = languages.filter((language) => language.rarity === filters.rarity);
  }
  if (filters.core) {
    // Sort by core first
    const coreLangs = (getVariable(id, 'CORE_LANGUAGES')?.value ?? []) as string[];
    languages = languages.map((language) => ({
      ...language,
      _is_core: coreLangs.includes(language.name),
    }));
  }

  return languages.map((language) => {
    return {
      ...language,
      _select_uuid: `${language.id}`,
      _content_type: 'language' as ContentType,
    };
  });
}

async function getTraitList(id: StoreID, operationUUID: string, filters: OperationSelectFiltersTrait) {
  let traits = await fetchContentAll<Trait>('trait', getDefaultSources('PAGE'));

  traits = traits.filter((trait) => isTraitVisible(id, trait));

  if (filters.isCreature) {
    traits = traits.filter((trait) => trait.meta_data?.creature_trait);
  }
  if (filters.isAncestry) {
    traits = traits.filter((trait) => trait.meta_data?.ancestry_trait || trait.meta_data?.versatile_heritage_trait);
  }
  if (filters.isClass) {
    traits = traits.filter((trait) => trait.meta_data?.class_trait);
  }

  return traits.map((trait) => {
    return {
      ...trait,
      _select_uuid: `${trait.id}`,
      _content_type: 'trait' as ContentType,
    };
  });
}

/**
 * Applies the optional item-trait filters of an ADJ_VALUE selection to a list of items.
 * - `filters.traits`: keeps items that have at least ONE of the listed traits (any-match —
 *   unlike ability block trait filters, since e.g. "a weapon with the dwarf or goblin trait"
 *   can never match ALL of a long trait list).
 * - `filters.hasAncestryTrait`: keeps items that carry any ancestry / versatile heritage trait
 *   (backs Unconventional Weaponry-style selections).
 * @param items - Items backing the selection list (weapons or armor)
 * @param filters - The ADJ_VALUE selection filters
 * @returns The filtered item list
 */
async function filterItemsByTraitFilters(items: Item[], filters: OperationSelectFiltersAdjValue): Promise<Item[]> {
  let filtered = items;

  if (filters.traits && filters.traits.length > 0) {
    const tDatas = await Promise.all(
      filters.traits.map((t) =>
        // If it's a number, it's a trait id, otherwise it's a legacy trait name
        isNumber(t) ? t : fetchTraitByName(t)
      )
    );
    const traitIds = tDatas.map((t) => (isNumber(t) ? t : t?.id)).filter(isTruthy);
    filtered = filtered.filter((item) => intersection(item.traits ?? [], traitIds).length > 0);
  }

  if (filters.hasAncestryTrait) {
    const allTraits = await fetchContentAll<Trait>('trait', getDefaultSources('PAGE'));
    const ancestryTraitIds = new Set(
      allTraits.filter((t) => t.meta_data?.ancestry_trait || t.meta_data?.versatile_heritage_trait).map((t) => t.id)
    );
    filtered = filtered.filter((item) => (item.traits ?? []).some((traitId) => ancestryTraitIds.has(traitId)));
  }

  if (filters.rarities && filters.rarities.length > 0) {
    filtered = filtered.filter((item) => filters.rarities!.includes(item.rarity));
  }

  return filtered;
}

/**
 * Build weapon adjustment choices with a unique selection identity and a shared mechanical variable.
 *
 * Different weapon names can normalize to the same proficiency variable. Keep distinct names and
 * familiarity categories selectable, collapse only options with the same effect, and preserve the
 * historic variable-name selection value for the first canonical option so saved selections remain valid.
 */
function buildWeaponSelectionOptions(
  weapons: Item[],
  filters: OperationSelectFiltersAdjValue
): ObjectWithUUID[] {
  const sortedWeapons = [...weapons].sort((a, b) => a.id - b.id);
  const seenSemanticOptions = new Set<string>();
  const candidates: Array<{ weapon: Item; variableName: string; category: string }> = [];

  for (const weapon of sortedWeapons) {
    const variableName = `WEAPON_${labelToVariable(weapon.name)}`;
    const category = weapon.meta_data?.category ?? '';
    const semanticKey = JSON.stringify([variableName, weapon.name, category]);
    if (seenSemanticOptions.has(semanticKey)) continue;
    seenSemanticOptions.add(semanticKey);
    candidates.push({ weapon, variableName, category });
  }

  const nameCounts = new Map<string, number>();
  for (const { weapon } of candidates) {
    const key = weapon.name.trim().toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }

  const seenVariables = new Set<string>();
  return candidates.map(({ weapon, variableName, category }) => {
    const isFirstForVariable = !seenVariables.has(variableName);
    seenVariables.add(variableName);
    const uuid = isFirstForVariable ? variableName : `${variableName}::item:${weapon.id}`;
    const displayNameKey = weapon.name.trim().toLowerCase();
    const displayLabel =
      (nameCounts.get(displayNameKey) ?? 0) > 1
        ? `${weapon.name} (${category || 'uncategorized'})`
        : weapon.name;

    return {
      _select_uuid: uuid,
      _content_type: 'ability-block' as ContentType,
      id: variableName,
      name: weapon.name,
      _display_label: displayLabel,
      _item_category: category,
      value: filters.value,
      variable: variableName,
    };
  });
}

async function getAdjValueList(id: StoreID, operationUUID: string, filters: OperationSelectFiltersAdjValue) {
  let variables: Variable[] = [];
  // Armor selectors remain variable-backed; retain their authored catalog labels.
  const itemNames = new Map<string, string>();

  if (filters.group === 'SKILL') {
    variables = getAllSkillVariables(id);
    if (filters.skillRules === 'expert-mechanic') {
      const context = getSkillEffectContext(id);
      const rankBefore = (variable: VariableProf) =>
        (context ? getSkillSelectionPreview(id, variable.name, 'E', context)?.from : undefined) ??
        compileProficiencyType(variable.value);
      const preferred = variables.filter(
        (variable): variable is VariableProf =>
          variable.type === 'prof' &&
          ['SKILL_COMPUTERS', 'SKILL_CRAFTING'].includes(variable.name) &&
          !isProficiencyTypeGreaterOrEqual(rankBefore(variable), 'E')
      );
      variables = preferred.length
        ? preferred
        : variables.filter((variable) => variable.type === 'prof' && rankBefore(variable) === 'T');
    }
  }
  if (filters.group === 'ADD-LORE') {
    variables = getAllSkillVariables(id).filter((variable) => variable.name.startsWith('SKILL_LORE_'));
  }
  if (filters.group === 'ATTRIBUTE') {
    variables = getAllAttributeVariables(id);
  }
  if (filters.group === 'WEAPON-GROUP') {
    variables = getAllWeaponGroupVariables(id).filter(
      (variable) => !/_(?:SIMPLE|MARTIAL|ADVANCED|UNARMED_ATTACK)$/.test(variable.name)
    );
  }
  if (filters.group === 'ARMOR-GROUP') {
    variables = getAllArmorGroupVariables(id);
  }
  if (filters.group === 'WEAPON') {
    const items = await fetchContentAll<Item>('item', getDefaultSources('PAGE'));
    const weapons = await filterItemsByTraitFilters(
      items.filter((item) => item.group === 'WEAPON'),
      filters
    );
    return buildWeaponSelectionOptions(weapons, filters);
  }
  if (filters.group === 'ARMOR') {
    const items = await fetchContentAll<Item>('item', getDefaultSources('PAGE'));
    const armor = await filterItemsByTraitFilters(
      items.filter((item) => item.group === 'ARMOR'),
      filters
    );
    variables = armor.map((a) => {
      const name = `ARMOR_${labelToVariable(a.name)}`;
      itemNames.set(name, a.name);
      return {
        name,
        type: 'prof',
        value: { value: 'U', increases: 0 },
      } satisfies VariableProf;
    });
  }

  const seenVariables = new Set<string>();
  const uniqueVariables = variables.filter((variable) => {
    if (seenVariables.has(variable.name)) return false;
    seenVariables.add(variable.name);
    return true;
  });

  return uniqueVariables.map((variable) => {
    return {
      _select_uuid: `${variable.name}`,
      _content_type: 'ability-block' as ContentType,
      id: `${variable.name}`,
      name: itemNames.get(variable.name) ?? (variable ? variableToLabel(variable) : 'Unknown Value'),
      _item_category: undefined,
      value: filters.value,
      variable: variable.name,
    };
  });
}

export async function determinePredefinedSelectionList(
  id: StoreID,
  operationId: string,
  type: OperationSelectOptionType,
  options: OperationSelectOption[]
): Promise<ObjectWithUUID[]> {
  if (type === 'ABILITY_BLOCK') {
    return await getAbilityBlockPredefinedList(options as OperationSelectOptionAbilityBlock[]);
  } else if (type === 'SPELL') {
    return await getSpellPredefinedList(options as OperationSelectOptionSpell[]);
  } else if (type === 'LANGUAGE') {
    return await getLanguagePredefinedList(options as OperationSelectOptionLanguage[]);
  } else if (type === 'ADJ_VALUE') {
    return await getAdjValuePredefinedList(id, options as OperationSelectOptionAdjValue[]);
  } else if (type === 'CUSTOM') {
    return await getCustomPredefinedList(id, operationId, options as OperationSelectOptionCustom[]);
  }
  return [];
}

async function getAbilityBlockPredefinedList(options: OperationSelectOptionAbilityBlock[]) {
  const abilityBlocks = await Promise.all(
    options.map((option) => fetchContentById<AbilityBlock>('ability-block', option.operation.data.abilityBlockId))
  );

  const result = [];
  for (const abilityBlock of abilityBlocks) {
    if (abilityBlock) {
      const option = options.find((option) => option.operation.data.abilityBlockId === abilityBlock.id);
      result.push({
        ...abilityBlock,
        _select_uuid: option!.id,
        _content_type: 'ability-block' as ContentType,
      });
    }
  }
  return result;
}

async function getSpellPredefinedList(options: OperationSelectOptionSpell[]) {
  const spells = await Promise.all(
    options.map((option) => fetchContentById<Spell>('spell', option.operation.data.spellId))
  );

  const result = [];
  for (const spell of spells) {
    if (spell) {
      const option = options.find((option) => option.operation.data.spellId === spell.id);
      const firstOption = options.length > 0 ? options[0] : undefined;
      result.push({
        ...spell,
        _select_uuid: option!.id,
        _content_type: 'spell' as ContentType,
        _meta_data: {
          ...firstOption?.operation.data,
        },
      });
    }
  }
  return result;
}

async function getLanguagePredefinedList(options: OperationSelectOptionLanguage[]) {
  const languages = await Promise.all(
    options.map((option) => fetchContentById<Language>('language', option.operation.data.languageId))
  );

  const result = [];
  for (const language of languages) {
    if (language) {
      const option = options.find((option) => option.operation.data.languageId === language.id);
      result.push({
        ...language,
        _select_uuid: option!.id,
        _content_type: 'language' as ContentType,
      });
    }
  }
  return result;
}

async function getAdjValuePredefinedList(id: StoreID, options: OperationSelectOptionAdjValue[]) {
  return options.map((option) => {
    const variable = getVariable(id, option.operation.data.variable);
    return {
      _select_uuid: option.operation.id,
      _content_type: 'ability-block' as ContentType,
      id: option.operation.id,
      name: variable ? variableToLabel(variable) : 'Unknown Value',
      value: option.operation.data.value,
      variable: option.operation.data.variable,
    };
  });
}

async function getCustomPredefinedList(id: StoreID, operationId: string, options: OperationSelectOptionCustom[]) {
  const allInjectableData = (getVariable<VariableListStr>(id, 'INJECT_SELECT_OPTIONS')?.value ?? []).filter((v) =>
    // Quick way to filter out misc inject options
    v.includes(operationId)
  );
  const injectedOptions = allInjectableData
    .map((v) => {
      try {
        return JSON.parse(v) as InjectedSelectOption;
      } catch (e) {
        return null;
      }
    })
    .filter((v) => v && v?.opId === operationId)
    .map((v) => v!.option);

  return applyCustomSelectionRules(id, operationId, [...options, ...injectedOptions]).map((option) => {
    return {
      _select_uuid: option.id,
      _content_type: 'ability-block' as ContentType,
      _custom_select: {
        title: option.title,
        description: option.description,
        operations: option.operations,
      } satisfies GenericData,
      id: option.id,
      name: option.title,
      title: option.title,
      description: option.description,
      operations: option.operations,
    };
  });
}

export async function extendOperations(
  obj: AbilityBlock | ObjectWithUUID,
  operations: Operation[] | undefined
): Promise<Operation[]> {
  if (!obj || !obj.traits || obj.traits.length === 0 || !hasTraitType('DEDICATION', obj.traits)) {
    return operations ?? [];
  }

  const archetype = await fetchArchetypeByDedicationFeat(obj.id, {
    content_source_id: obj.content_source_id,
    traits: obj.traits,
  });
  if (!archetype) {
    return operations ?? [];
  }

  return [
    ...(operations ?? []),
    {
      ...createDefaultOperation<OperationGiveTrait>('giveTrait'),
      data: {
        traitId: archetype.trait_id,
      },
    } satisfies OperationGiveTrait,
  ];
}

export function isSkillAlreadyTrained(varId: StoreID, variableName: string, value: VariableValue): boolean {
  const variable = getAllSkillVariables(varId).find((v) => v.name === variableName);
  if (!variable) {
    return false;
  }
  const profType = (value as ProficiencyValue).value;
  if (profType !== 'T') return false;
  return isProficiencyTypeGreaterOrEqual(compileProficiencyType(variable.value), profType);
}
