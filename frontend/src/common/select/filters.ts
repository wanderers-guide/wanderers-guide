import { ActionCost } from '@schemas/content';
import { meetsPrerequisites } from '@variables/prereq-detection';

/**
 * Filter keys for feat action costs. Compound action costs (such as
 * `ONE-TO-TWO-ACTIONS` or `REACTION-OR-ONE-ACTION`) match each constituent key.
 */
export type FeatActionFilterKey =
  | 'ONE-ACTION'
  | 'TWO-ACTIONS'
  | 'THREE-ACTIONS'
  | 'FREE-ACTION'
  | 'REACTION'
  | 'PASSIVE';

/**
 * Active filter state for feat selection modals.
 */
export type FeatFilterState = {
  onlyPrereqsMet: boolean;
  actions: FeatActionFilterKey[];
  levels: number[];
  traitIds: number[];
};

/**
 * Secondary (popover) filter state that resets each time a feat modal opens.
 */
export type SecondaryFeatFilterState = Omit<FeatFilterState, 'onlyPrereqsMet'>;

/**
 * Facet values present in the current feat slot's eligible options.
 */
export type FeatFilterFacets = {
  levels: number[];
  traitIds: number[];
};

/**
 * Ordered action cost chips shown in the feat filter popover.
 */
export const FEAT_ACTION_FILTER_OPTIONS: ReadonlyArray<{
  key: FeatActionFilterKey;
  shortLabel: string;
  label: string;
  actionCost?: ActionCost;
}> = [
  { key: 'ONE-ACTION', shortLabel: '1A', label: 'One Action', actionCost: 'ONE-ACTION' },
  { key: 'TWO-ACTIONS', shortLabel: '2A', label: 'Two Actions', actionCost: 'TWO-ACTIONS' },
  { key: 'THREE-ACTIONS', shortLabel: '3A', label: 'Three Actions', actionCost: 'THREE-ACTIONS' },
  { key: 'FREE-ACTION', shortLabel: 'Free', label: 'Free Action', actionCost: 'FREE-ACTION' },
  { key: 'REACTION', shortLabel: 'Reaction', label: 'Reaction', actionCost: 'REACTION' },
  { key: 'PASSIVE', shortLabel: 'Passive', label: 'Passive (no action cost)' },
];

export const DEFAULT_SECONDARY_FEAT_FILTERS: SecondaryFeatFilterState = {
  actions: [],
  levels: [],
  traitIds: [],
};

const ACTION_MATCH_MAP: Record<Exclude<FeatActionFilterKey, 'PASSIVE'>, ReadonlyArray<ActionCost>> = {
  'ONE-ACTION': ['ONE-ACTION', 'ONE-TO-TWO-ACTIONS', 'ONE-TO-THREE-ACTIONS', 'REACTION-OR-ONE-ACTION'],
  'TWO-ACTIONS': ['TWO-ACTIONS', 'ONE-TO-TWO-ACTIONS', 'ONE-TO-THREE-ACTIONS', 'TWO-TO-THREE-ACTIONS'],
  'THREE-ACTIONS': ['THREE-ACTIONS', 'ONE-TO-THREE-ACTIONS', 'TWO-TO-THREE-ACTIONS'],
  'FREE-ACTION': ['FREE-ACTION'],
  REACTION: ['REACTION', 'REACTION-OR-ONE-ACTION'],
};

/**
 * Returns true when a feat's action cost matches at least one selected action filter key.
 */
export function matchesFeatActionFilter(
  actionCost: ActionCost | null | undefined,
  selectedActions: ReadonlyArray<FeatActionFilterKey>
): boolean {
  if (selectedActions.length === 0) return true;
  if (!actionCost) {
    return selectedActions.includes('PASSIVE');
  }
  return selectedActions.some((key) => {
    if (key === 'PASSIVE') return false;
    return ACTION_MATCH_MAP[key].includes(actionCost);
  });
}

/**
 * Returns true when the active character is not known to fail the feat's prerequisites.
 * Feats with no prerequisites or with `FULLY`, `PARTIALLY`, or `UNKNOWN` results stay visible
 * so ambiguous rules text is never silently hidden.
 */
export function matchesFeatPrereqFilter(prerequisites: string[] | null | undefined): boolean {
  if (!prerequisites || prerequisites.length === 0) return true;
  return meetsPrerequisites('CHARACTER', prerequisites).result !== 'NOT';
}

/**
 * Returns true when a feat option satisfies all active secondary filters (action, level, traits).
 */
export function matchesSecondaryFeatFilters(
  option: Record<string, any>,
  filters: SecondaryFeatFilterState
): boolean {
  if (!matchesFeatActionFilter(option.actions as ActionCost | null | undefined, filters.actions)) {
    return false;
  }

  if (filters.levels.length > 0) {
    const level = typeof option.level === 'number' ? option.level : null;
    if (level === null || !filters.levels.includes(level)) {
      return false;
    }
  }

  if (filters.traitIds.length > 0) {
    const optionTraits: number[] = Array.isArray(option.traits) ? option.traits : [];
    const hasAllSelectedTraits = filters.traitIds.every((traitId) => optionTraits.includes(traitId));
    if (!hasAllSelectedTraits) {
      return false;
    }
  }

  return true;
}

/**
 * Returns true when a feat option satisfies both prerequisite and secondary filters.
 */
export function matchesFeatFilters(option: Record<string, any>, filters: FeatFilterState): boolean {
  if (filters.onlyPrereqsMet && !matchesFeatPrereqFilter(option.prerequisites as string[] | null | undefined)) {
    return false;
  }
  return matchesSecondaryFeatFilters(option, filters);
}

/**
 * Counts how many secondary filter categories (Action, Level, Traits) are currently active.
 */
export function countSecondaryFeatFilters(filters: SecondaryFeatFilterState): number {
  let count = 0;
  if (filters.actions.length > 0) count += 1;
  if (filters.levels.length > 0) count += 1;
  if (filters.traitIds.length > 0) count += 1;
  return count;
}

/**
 * Extracts sorted unique levels and trait IDs present across a slot's eligible feat options.
 */
export function extractFeatFilterFacets(options: ReadonlyArray<Record<string, any>>): FeatFilterFacets {
  const levelSet = new Set<number>();
  const traitSet = new Set<number>();

  for (const option of options) {
    if (typeof option.level === 'number') {
      levelSet.add(option.level);
    }
    if (Array.isArray(option.traits)) {
      for (const traitId of option.traits) {
        if (typeof traitId === 'number') {
          traitSet.add(traitId);
        }
      }
    }
  }

  return {
    levels: Array.from(levelSet).sort((a, b) => a - b),
    traitIds: Array.from(traitSet).sort((a, b) => a - b),
  };
}
