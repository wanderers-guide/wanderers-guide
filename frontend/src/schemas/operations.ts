import { z } from 'zod';

import { AbilityBlockTypeSchema, CastingAttributeSchema, ContentTypeSchema, RaritySchema } from './shared';
import {
  ExtendedProficiencyTypeSchema,
  ExtendedProficiencyValueSchema,
  ExtendedVariableValueSchema,
  StoreIDSchema,
  VariableSchema,
  VariableTypeSchema,
  VariableValueSchema,
} from './variables';

// ─── ObjectWithUUID ───────────────────────────────────────────────────────────
// Runtime-flexible content entity that carries selection metadata.
// .catchall(z.any()) models the [key: string]: any index signature.

export const ObjectWithUUIDSchema = z
  .object({
    _select_uuid: z.string(),
    _content_type: ContentTypeSchema,
    _meta_data: z.record(z.string(), z.any()).optional(),
  })
  .catchall(z.any());
export type ObjectWithUUID = z.infer<typeof ObjectWithUUIDSchema>;

// ─── Enums ────────────────────────────────────────────────────────────────────

export const OperationTypeSchema = z.enum([
  'adjValue',
  'addBonusToValue',
  'setValue',
  'createValue',
  'bindValue',
  'giveAbilityBlock',
  'removeAbilityBlock',
  'giveLanguage',
  'removeLanguage',
  'conditional',
  'select',
  'giveSpell',
  'removeSpell',
  'giveItem',
  'giveTrait',
  'giveSpellSlot',
  'injectSelectOption',
  'injectText',
  'sendNotification',
  'defineCastingSource',
]);
export type OperationType = z.infer<typeof OperationTypeSchema>;

export const ConditionOperatorSchema = z.enum([
  '',
  'INCLUDES',
  'NOT_INCLUDES',
  'EQUALS',
  'NOT_EQUALS',
  'LESS_THAN',
  'GREATER_THAN',
  'GREATER_THAN_OR_EQUALS',
  'LESS_THAN_OR_EQUALS',
]);
export type ConditionOperator = z.infer<typeof ConditionOperatorSchema>;

export const OperationSelectOptionTypeSchema = z.enum([
  'CUSTOM',
  'ABILITY_BLOCK',
  'SPELL',
  'LANGUAGE',
  'TRAIT',
  'ADJ_VALUE',
]);
export type OperationSelectOptionType = z.infer<typeof OperationSelectOptionTypeSchema>;

// ─── Spell Metadata ───────────────────────────────────────────────────────────

export const SpellMetadataSchema = z.object({
  type: z.enum(['NORMAL', 'FOCUS', 'INNATE']),
  castingSource: z.string().optional(),
  // Additional named lists retain the grant's normal casting source and ownership.
  listSources: z.array(z.string().min(1)).optional(),
  rank: z.number().nullable().optional(),
  tradition: z.enum(['ARCANE', 'OCCULT', 'PRIMAL', 'DIVINE']).optional(),
  casts: z.number().nullable().optional(),
  attribute: CastingAttributeSchema.optional(),
});
export type SpellMetadata = z.infer<typeof SpellMetadataSchema>;

export const GiveSpellDataSchema = SpellMetadataSchema.extend({ spellId: z.number() });
export type GiveSpellData = z.infer<typeof GiveSpellDataSchema>;

/** Calculated grants may carry an expiration marker; authored giveSpell data never does. */
export const ComputedSpellDataSchema = GiveSpellDataSchema.extend({
  // Execution-only marker for an opt-in daily selection, never a database entry.
  preparation: z.union([z.literal('initial'), z.string().uuid()]).optional(),
});
export type ComputedSpellData = z.infer<typeof ComputedSpellDataSchema>;

// ─── Condition Check ──────────────────────────────────────────────────────────

export const ConditionCheckDataSchema = z.object({
  id: z.string(),
  name: z.string(),
  data: VariableSchema.optional(),
  type: VariableTypeSchema.optional(),
  operator: ConditionOperatorSchema,
  value: z.union([z.string(), z.number()]),
});
export type ConditionCheckData = z.infer<typeof ConditionCheckDataSchema>;

export const ContributionCheckSchema = z
  .object({
    categories: z.array(z.enum(['heritage', 'ancestry-feat', 'class-feat', 'archetype-feat'])).min(1),
    excludeCurrentContent: z.literal(true),
    match: z.literal('typed-amount'),
  })
  .strict();
export type ContributionCheck = z.infer<typeof ContributionCheckSchema>;
export const ContributionChecksSchema = z
  .unknown()
  // Reject this authored key before the record parser's prototype protection silently discards it.
  .refine((value) => typeof value !== 'object' || value === null || !Object.hasOwn(value, '__proto__'), {
    message: 'Reserved contribution check key __proto__.',
  })
  .pipe(z.record(z.string(), ContributionCheckSchema));

/** Look up only an authored own qualifier, never an inherited object property. */
export function getContributionCheck(
  checks: Record<string, ContributionCheck> | undefined,
  id: string
): ContributionCheck | undefined {
  return checks && Object.hasOwn(checks, id) ? checks[id] : undefined;
}

/** Opt-in checks must remain attached to an explicit, supported authored check. */
export function validateContributionChecks(data: OperationConditional['data']): void {
  if (data.contributionChecks === undefined) return;
  ContributionChecksSchema.parse(data.contributionChecks);
  for (const id of Object.keys(data.contributionChecks)) {
    const checks = (data.conditions ?? []).filter((check) => check.id === id);
    if (checks.length !== 1 || checks[0].type !== 'list-str' || checks[0].operator !== 'INCLUDES') {
      throw new Error(`Unsupported contribution check ${id}: requires one list-str INCLUDES check.`);
    }
  }
}

// ─── Operation Options ────────────────────────────────────────────────────────

export const OperationOptionsSchema = z.object({
  sourceLevel: z.number().optional(),
  doOnlyValueCreation: z.boolean().optional(),
  doConditionals: z.boolean().optional(),
  doOnlyConditionals: z.boolean().optional(),
  onlyConditionalsWhitelist: z.array(z.string()).optional(),
  // Internal context for the child Lore selections of one Additional Lore grant.
  grantedLore: z.string().optional(),
});
export type OperationOptions = z.infer<typeof OperationOptionsSchema>;

// ─── Non-recursive individual operation schemas ───────────────────────────────

export const OperationAdjValueSchema = z.object({
  id: z.string(),
  type: z.literal('adjValue'),
  data: z.object({ variable: z.string(), value: ExtendedVariableValueSchema }),
  /**
   * Optional level at which a character-scoped operation is earned. Skill
   * training grants need this so a level-3 grant is ordered before later
   * increases instead of being replayed at the character's final level.
   */
  level: z.number().int().min(1).optional(),
});
export type OperationAdjValue = z.infer<typeof OperationAdjValueSchema>;

export const OperationAddBonusToValueSchema = z.object({
  id: z.string(),
  type: z.literal('addBonusToValue'),
  data: z.object({
    variable: z.string(),
    value: z.union([z.number(), z.string()]).nullable().optional(),
    type: z.string().optional(),
    text: z.string(),
  }),
});
export type OperationAddBonusToValue = z.infer<typeof OperationAddBonusToValueSchema>;

export const OperationSetValueSchema = z.object({
  id: z.string(),
  type: z.literal('setValue'),
  data: z.object({ variable: z.string(), value: VariableValueSchema }),
});
export type OperationSetValue = z.infer<typeof OperationSetValueSchema>;

export const OperationCreateValueSchema = z.object({
  id: z.string(),
  type: z.literal('createValue'),
  data: z.object({ variable: z.string(), type: VariableTypeSchema, value: ExtendedVariableValueSchema }),
});
export type OperationCreateValue = z.infer<typeof OperationCreateValueSchema>;

export const OperationBindValueSchema = z.object({
  id: z.string(),
  type: z.literal('bindValue'),
  data: z.object({
    variable: z.string(),
    value: z.object({
      storeId: StoreIDSchema,
      variable: z.string(),
      offset: z.number().finite().optional(),
      includeBonuses: z.boolean().optional(),
    }),
  }),
});
export type OperationBindValue = z.infer<typeof OperationBindValueSchema>;

export const OperationGiveAbilityBlockSchema = z.object({
  id: z.string(),
  type: z.literal('giveAbilityBlock'),
  data: z.object({ type: AbilityBlockTypeSchema, abilityBlockId: z.number(), grantedLore: z.string().optional() }),
});
export type OperationGiveAbilityBlock = z.infer<typeof OperationGiveAbilityBlockSchema>;

export const OperationRemoveAbilityBlockSchema = z.object({
  id: z.string(),
  type: z.literal('removeAbilityBlock'),
  data: z.object({ type: AbilityBlockTypeSchema, abilityBlockId: z.number() }),
});
export type OperationRemoveAbilityBlock = z.infer<typeof OperationRemoveAbilityBlockSchema>;

export const OperationGiveLanguageSchema = z.object({
  id: z.string(),
  type: z.literal('giveLanguage'),
  data: z.object({ languageId: z.number() }),
});
export type OperationGiveLanguage = z.infer<typeof OperationGiveLanguageSchema>;

export const OperationRemoveLanguageSchema = z.object({
  id: z.string(),
  type: z.literal('removeLanguage'),
  data: z.object({ languageId: z.number() }),
});
export type OperationRemoveLanguage = z.infer<typeof OperationRemoveLanguageSchema>;

export const OperationGiveSpellSchema = z.object({
  id: z.string(),
  type: z.literal('giveSpell'),
  data: GiveSpellDataSchema,
});
export type OperationGiveSpell = z.infer<typeof OperationGiveSpellSchema>;

export const OperationRemoveSpellSchema = z.object({
  id: z.string(),
  type: z.literal('removeSpell'),
  data: z.object({ spellId: z.number() }),
});
export type OperationRemoveSpell = z.infer<typeof OperationRemoveSpellSchema>;

export const OperationGiveSpellSlotSchema = z.object({
  id: z.string(),
  type: z.literal('giveSpellSlot'),
  data: z.object({
    castingSource: z.string(),
    // Opt-in preparation restriction; absence retains ordinary spell-slot behavior.
    spellListSource: z.string().min(1).optional(),
    slots: z.array(z.object({ lvl: z.number(), rank: z.number(), amt: z.number().nullable() })),
  }),
});
export type OperationGiveSpellSlot = z.infer<typeof OperationGiveSpellSlotSchema>;

export const OperationGiveItemSchema = z.object({
  id: z.string(),
  type: z.literal('giveItem'),
  data: z.object({ itemId: z.number() }),
});
export type OperationGiveItem = z.infer<typeof OperationGiveItemSchema>;

export const OperationGiveTraitSchema = z.object({
  id: z.string(),
  type: z.literal('giveTrait'),
  data: z.object({ traitId: z.number() }),
});
export type OperationGiveTrait = z.infer<typeof OperationGiveTraitSchema>;

export const OperationInjectTextSchema = z.object({
  id: z.string(),
  type: z.literal('injectText'),
  data: z.object({
    type: z.union([ContentTypeSchema, AbilityBlockTypeSchema]),
    id: z.number(),
    text: z.string(),
  }),
});
export type OperationInjectText = z.infer<typeof OperationInjectTextSchema>;

export const OperationSendNotificationSchema = z.object({
  id: z.string(),
  type: z.literal('sendNotification'),
  data: z.object({ title: z.string(), message: z.string(), color: z.string() }),
});
export type OperationSendNotification = z.infer<typeof OperationSendNotificationSchema>;

export const OperationDefineCastingSourceSchema = z.object({
  id: z.string(),
  type: z.literal('defineCastingSource'),
  data: z.object({ variable: z.literal('CASTING_SOURCES'), value: VariableValueSchema }),
});
export type OperationDefineCastingSource = z.infer<typeof OperationDefineCastingSourceSchema>;

export const OperationInjectSelectOptionSchema = z.object({
  id: z.string(),
  type: z.literal('injectSelectOption'),
  data: z.object({ variable: z.literal('INJECT_SELECT_OPTIONS'), value: VariableValueSchema }),
});
export type OperationInjectSelectOption = z.infer<typeof OperationInjectSelectOptionSchema>;

// ─── Select Filter schemas (non-recursive — inferred) ─────────────────────────

export const OperationSelectFiltersAbilityBlockSchema = z.object({
  id: z.string(),
  type: z.literal('ABILITY_BLOCK'),
  level: z.object({
    min: z.number().nullable().optional(),
    // Max may be a fixed number or a variable expression string (e.g. `{{LEVEL}}` or `{{LEVEL/2}}`)
    // that's resolved against the character at selection time. Needed for retrain-style feats
    // (SF2e Adaptive Talent / In Another Life) and class archetype "max half your level" selections.
    max: z.union([z.number(), z.string()]).nullable().optional(),
  }),
  traits: z.array(z.union([z.string(), z.number()])).optional(),
  excludedTraits: z.array(z.union([z.string(), z.number()])).optional(),
  // Only include options associated with this skill — matched against the ability block's
  // `meta_data.skill` tags or its prerequisites (e.g. "trained in Computers").
  // Needed for SF2e Operative specializations ("gain a skill feat tied to your specialization's skill").
  skill: z.string().optional(),
  abilityBlockType: AbilityBlockTypeSchema.optional(),
  isFromClass: z.boolean().optional(),
  isFromAncestry: z.boolean().optional(),
  isFromArchetype: z.boolean().optional(),
});
export type OperationSelectFiltersAbilityBlock = z.infer<typeof OperationSelectFiltersAbilityBlockSchema>;

export const OperationSelectFiltersSpellSchema = z
  .object({
    id: z.string(),
    type: z.literal('SPELL'),
    level: z.object({ min: z.number().nullable().optional(), max: z.number().nullable().optional() }),
    // Trait IDs, or legacy trait names — matches the ability-block filter above.
    traits: z.array(z.union([z.string(), z.number()])).optional(),
    traditions: z.array(z.string()).optional(),
    rarity: RaritySchema.optional(),
    // Resolve the selected ability block's casting-source tradition before its conditional grants run.
    traditionFromSelection: z
      .object({
        key: z.string(),
        castingSource: z.string(),
      })
      .optional(),
    spellData: SpellMetadataSchema.optional(),
    // Opt-in database choices use this casting source's independently known spells.
    knownSpellSource: z.string().min(1).optional(),
    // Opt-in choices expire when this entity next rests, not when it recalculates.
    dailyPreparation: z.literal(true).optional(),
    // A paired choice may exclude the rank of one earlier selector under the same owner.
    distinctRankFromSelections: z.array(z.string().uuid()).min(1).max(1).optional(),
  })
  .superRefine((filters, context) => {
    if (filters.distinctRankFromSelections && filters.knownSpellSource === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['distinctRankFromSelections'],
        message: 'A rank pair requires a spell database source.',
      });
    }
    if (filters.dailyPreparation) {
      const rank = filters.level.min;
      if (
        filters.knownSpellSource === undefined ||
        filters.distinctRankFromSelections !== undefined ||
        rank === undefined ||
        rank === null ||
        !Number.isInteger(rank) ||
        rank < 1 ||
        rank > 10 ||
        filters.level.max !== rank ||
        !filters.spellData?.listSources?.length ||
        filters.spellData.listSources.some((source) => source.length === 0)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['dailyPreparation'],
          message: 'Daily choices require one rank from 1 to 10, a database source and a named spell list.',
        });
      }
    }
    if (
      filters.knownSpellSource !== undefined &&
      (filters.spellData?.type !== 'NORMAL' ||
        filters.spellData.castingSource !== filters.knownSpellSource ||
        filters.spellData.rank !== undefined)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['spellData'],
        message: 'Database choices retain their source and selected known rank.',
      });
    }
  });
export type OperationSelectFiltersSpell = z.infer<typeof OperationSelectFiltersSpellSchema>;

export const OperationSelectFiltersLanguageSchema = z.object({
  id: z.string(),
  type: z.literal('LANGUAGE'),
  rarity: RaritySchema.optional(),
  core: z.boolean().optional(),
});
export type OperationSelectFiltersLanguage = z.infer<typeof OperationSelectFiltersLanguageSchema>;

export const OperationSelectFiltersTraitSchema = z.object({
  id: z.string(),
  type: z.literal('TRAIT'),
  isAncestry: z.boolean().optional(),
  isCreature: z.boolean().optional(),
  isClass: z.boolean().optional(),
});
export type OperationSelectFiltersTrait = z.infer<typeof OperationSelectFiltersTraitSchema>;

export const OperationSelectFiltersAdjValueSchema = z.object({
  id: z.string(),
  type: z.literal('ADJ_VALUE'),
  group: z.enum(['ATTRIBUTE', 'SKILL', 'ADD-LORE', 'WEAPON-GROUP', 'WEAPON', 'ARMOR-GROUP', 'ARMOR']),
  value: z.union([VariableValueSchema, ExtendedProficiencyValueSchema]),
  // Restrict this printed grant using ranks before its own occurrence.
  skillRules: z.literal('expert-mechanic').optional(),
  // For item-backed groups (WEAPON / ARMOR) only: restrict the list to items that have at least
  // ONE of these traits (any-match, unlike ability block filters which require all).
  // Trait IDs, or legacy trait names — matches the ability-block filter above.
  traits: z.array(z.union([z.string(), z.number()])).optional(),
  // For the WEAPON group: restrict the list to weapons that carry an ancestry (or versatile
  // heritage) trait. Backs feats like Unconventional Weaponry / Kasatha weapon selections.
  hasAncestryTrait: z.boolean().optional(),
  // For item-backed groups (WEAPON / ARMOR) only: restrict the list to items of these rarities.
  rarities: z.array(RaritySchema).optional(),
  // For the WEAPON group: the chosen weapon's name is also appended to WEAPON_FAMILIARITY,
  // treating it as one proficiency category lower (martial->simple, advanced->martial) so it
  // tracks the character's category scaling. Backs "treat the chosen weapon as a simple weapon
  // for proficiency" feats (Unconventional Weaponry).
  addToFamiliarity: z.boolean().optional(),
  // Limit familiarity to selected weapon categories when a rule only changes advanced weapons.
  familiarityCategories: z.array(z.enum(['simple', 'martial', 'advanced', 'unarmed_attack'])).optional(),
});
export type OperationSelectFiltersAdjValue = z.infer<typeof OperationSelectFiltersAdjValueSchema>;

export const OperationSelectFiltersSchema = z.union([
  OperationSelectFiltersAbilityBlockSchema,
  OperationSelectFiltersSpellSchema,
  OperationSelectFiltersLanguageSchema,
  OperationSelectFiltersTraitSchema,
  OperationSelectFiltersAdjValueSchema,
]);
export type OperationSelectFilters = z.infer<typeof OperationSelectFiltersSchema>;

// ─── Select Option non-recursive variants (inferred) ─────────────────────────

// NOTE ON `.passthrough()`: inside a PREDEFINED select with `optionType: 'CUSTOM'`, each
// option carries a custom-display overlay — `title`, `description`, and nested `operations`
// — *in addition to* its base `type`/`operation` (e.g. Witchwarper's key-attribute options
// are `type: 'ADJ_VALUE'` but still hold a `title` of "Charisma"/"Intelligence"). The render
// pipeline (`getCustomPredefinedList`) derives the option's visible label from that `title`.
// Without `.passthrough()`, Zod validation at the content-cache boundary (`validateAndWarn`)
// strips those unknown keys, leaving the option label `undefined` and the select renders as
// blank rows. Passthrough preserves the overlay so custom selects display their options.
export const OperationSelectOptionAbilityBlockSchema = z
  .object({
    id: z.string(),
    type: z.literal('ABILITY_BLOCK'),
    operation: OperationGiveAbilityBlockSchema,
  })
  .passthrough();
export type OperationSelectOptionAbilityBlock = z.infer<typeof OperationSelectOptionAbilityBlockSchema>;

export const OperationSelectOptionSpellSchema = z
  .object({
    id: z.string(),
    type: z.literal('SPELL'),
    operation: OperationGiveSpellSchema,
  })
  .passthrough();
export type OperationSelectOptionSpell = z.infer<typeof OperationSelectOptionSpellSchema>;

export const OperationSelectOptionLanguageSchema = z
  .object({
    id: z.string(),
    type: z.literal('LANGUAGE'),
    operation: OperationGiveLanguageSchema,
  })
  .passthrough();
export type OperationSelectOptionLanguage = z.infer<typeof OperationSelectOptionLanguageSchema>;

export const OperationSelectOptionAdjValueSchema = z
  .object({
    id: z.string(),
    type: z.literal('ADJ_VALUE'),
    operation: OperationAdjValueSchema,
  })
  .passthrough();
export type OperationSelectOptionAdjValue = z.infer<typeof OperationSelectOptionAdjValueSchema>;

// ─── Recursive types — must be declared manually for z.lazy() ────────────────
// Zod cannot infer types that reference themselves. The explicit `type` declarations
// below are the source of truth; the schemas below are annotated with ZodType<T>.

export type OperationSelectOptionCustom = {
  id: string;
  type: 'CUSTOM';
  title: string;
  description: string;
  operations?: Operation[];
};

export type OperationSelectOption =
  | OperationSelectOptionCustom
  | OperationSelectOptionAbilityBlock
  | OperationSelectOptionSpell
  | OperationSelectOptionLanguage
  | OperationSelectOptionAdjValue;

export type OperationConditional = {
  id: string;
  type: 'conditional';
  data: {
    conditions?: ConditionCheckData[];
    contributionChecks?: Record<string, ContributionCheck>;
    trueOperations?: Operation[];
    falseOperations?: Operation[];
  };
};

export type OperationSelect = {
  id: string;
  type: 'select';
  data: {
    title?: string;
    description?: string;
    modeType: 'PREDEFINED' | 'FILTERED';
    optionType: OperationSelectOptionType;
    optionsPredefined?: OperationSelectOption[];
    optionsFilters?: OperationSelectFilters;
    selectionAliases?: string[];
    skillChoice?: SkillChoice;
  };
};

/** Explicit saved sibling identities for a Lore choice whose rank changes in another branch. */
const selectionIdentityListSchema = (maximum: number) =>
  z
    .array(z.string().uuid())
    .max(maximum)
    .refine((aliases) => new Set(aliases).size === aliases.length, 'Selection aliases must be unique.');

export const SelectionAliasesSchema = selectionIdentityListSchema(16);
const SelectionResultAliasesSchema = selectionIdentityListSchema(17);

const SkillVariableSchema = z.string().regex(/^SKILL_[A-Z0-9_]+$/);
const SkillChoiceSchema = z
  .strictObject({
    id: z.string().uuid(),
    previousIds: SelectionAliasesSchema.optional(),
    previousOptions: z.record(z.string().uuid(), SkillVariableSchema).optional(),
  })
  .refine(({ id, previousIds }) => !previousIds?.includes(id), 'The stable skill key cannot also be a previous key.');

export type SkillChoice = z.infer<typeof SkillChoiceSchema>;

/** A shared proficiency choice must have unambiguous skill identities. */
export function supportsSkillChoice(data: OperationSelect['data']): boolean {
  if (data.optionType !== 'ADJ_VALUE') return false;
  if (data.modeType === 'FILTERED') {
    const filter = data.optionsFilters;
    return filter?.type === 'ADJ_VALUE' && (filter.group === 'SKILL' || filter.group === 'ADD-LORE');
  }
  const options = data.optionsPredefined ?? [];
  const skills = options.map((option) =>
    option.type === 'ADJ_VALUE' && option.operation.type === 'adjValue' ? option.operation.data.variable : undefined
  );
  return (
    skills.length > 0 &&
    skills.every((skill) => SkillVariableSchema.safeParse(skill).success) &&
    new Set(skills).size === skills.length
  );
}

/** Validate the shared key without changing the older additional Lore alias contract. */
export function validateSkillChoice(operation: OperationSelect): void {
  if (operation.data.skillChoice === undefined) return;
  const identity = SkillChoiceSchema.parse(operation.data.skillChoice);
  if (!supportsSkillChoice(operation.data) || operation.data.selectionAliases !== undefined) {
    throw new Error('A stable skill choice requires a skill or Lore selector without selection aliases.');
  }
  const optionMappings = Object.entries(identity.previousOptions ?? {});
  if (operation.data.modeType === 'FILTERED' && optionMappings.length) {
    throw new Error('Filtered skills already use stable option keys.');
  }
  if (operation.data.modeType === 'PREDEFINED') {
    const options = (operation.data.optionsPredefined ?? []).filter((option) => option.type === 'ADJ_VALUE');
    for (const { operation: adjustment } of options) {
      const mapped = identity.previousOptions?.[adjustment.id];
      if (mapped && mapped !== adjustment.data.variable) {
        throw new Error('A previous option key cannot point to another skill.');
      }
    }
  }
}

/** Validate opt-in aliases without accepting names, transitive links, or unrelated selection kinds. */
export function validateSelectionAliases(operation: OperationSelect): void {
  if (operation.data.selectionAliases === undefined) return;
  const aliases: string[] = SelectionAliasesSchema.parse(operation.data.selectionAliases);
  z.string().uuid().parse(operation.id);
  if (aliases.includes(operation.id)) throw new Error('A selection cannot alias itself.');
  if (
    operation.data.modeType !== 'FILTERED' ||
    operation.data.optionType !== 'ADJ_VALUE' ||
    operation.data.optionsFilters?.type !== 'ADJ_VALUE' ||
    operation.data.optionsFilters.group !== 'ADD-LORE'
  ) {
    throw new Error('Selection aliases are supported only for filtered additional Lore choices.');
  }
}

export type Operation =
  | OperationAdjValue
  | OperationAddBonusToValue
  | OperationSetValue
  | OperationCreateValue
  | OperationBindValue
  | OperationGiveAbilityBlock
  | OperationRemoveAbilityBlock
  | OperationConditional
  | OperationSelect
  | OperationGiveLanguage
  | OperationRemoveLanguage
  | OperationGiveSpell
  | OperationRemoveSpell
  | OperationGiveSpellSlot
  | OperationGiveItem
  | OperationGiveTrait
  | OperationInjectSelectOption
  | OperationInjectText
  | OperationSendNotification
  | OperationDefineCastingSource;

export type OperationResult = {
  selection?: {
    id: string;
    title?: string;
    description?: string;
    options: ObjectWithUUID[];
    abilityBlockType?: z.infer<typeof AbilityBlockTypeSchema>;
    skillAdjustment?: z.infer<typeof ExtendedProficiencyTypeSchema>;
    aliases?: string[];
  };
  result?: {
    source?: ObjectWithUUID;
    results: OperationResult[];
  };
} | null;

// ─── Schemas for recursive types (annotated with ZodType<T>) ─────────────────

export const OperationSchema: z.ZodType<Operation> = z.lazy(() =>
  z.union([
    OperationAdjValueSchema,
    OperationAddBonusToValueSchema,
    OperationSetValueSchema,
    OperationCreateValueSchema,
    OperationBindValueSchema,
    OperationGiveAbilityBlockSchema,
    OperationRemoveAbilityBlockSchema,
    z.object({
      id: z.string(),
      type: z.literal('conditional'),
      data: z
        .object({
          conditions: z.array(ConditionCheckDataSchema).optional(),
          contributionChecks: ContributionChecksSchema.optional(),
          trueOperations: z.array(z.lazy(() => OperationSchema)).optional(),
          falseOperations: z.array(z.lazy(() => OperationSchema)).optional(),
        })
        .superRefine((data, context) => {
          try {
            validateContributionChecks(data);
          } catch (error) {
            context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : String(error) });
          }
        }),
    }),
    z
      .object({
        id: z.string(),
        type: z.literal('select'),
        data: z.object({
          title: z.string().optional(),
          description: z.string().optional(),
          modeType: z.enum(['PREDEFINED', 'FILTERED']),
          optionType: OperationSelectOptionTypeSchema,
          optionsPredefined: z
            .array(
              z.union([
                z.object({
                  id: z.string(),
                  type: z.literal('CUSTOM'),
                  title: z.string(),
                  description: z.string(),
                  operations: z.array(z.lazy(() => OperationSchema)).optional(),
                }),
                OperationSelectOptionAbilityBlockSchema,
                OperationSelectOptionSpellSchema,
                OperationSelectOptionLanguageSchema,
                OperationSelectOptionAdjValueSchema,
              ])
            )
            .optional(),
          optionsFilters: OperationSelectFiltersSchema.optional(),
          selectionAliases: SelectionAliasesSchema.optional(),
          skillChoice: SkillChoiceSchema.optional(),
        }),
      })
      .superRefine((operation, context) => {
        try {
          validateSelectionAliases(operation);
          validateSkillChoice(operation);
        } catch (error) {
          context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : String(error) });
        }
      }),
    OperationGiveLanguageSchema,
    OperationRemoveLanguageSchema,
    OperationGiveSpellSchema,
    OperationRemoveSpellSchema,
    OperationGiveSpellSlotSchema,
    OperationGiveItemSchema,
    OperationGiveTraitSchema,
    OperationInjectSelectOptionSchema,
    OperationInjectTextSchema,
    OperationSendNotificationSchema,
    OperationDefineCastingSourceSchema,
  ])
);

export const OperationSelectOptionCustomSchema: z.ZodType<OperationSelectOptionCustom> = z.lazy(() =>
  z.object({
    id: z.string(),
    type: z.literal('CUSTOM'),
    title: z.string(),
    description: z.string(),
    operations: z.array(OperationSchema).optional(),
  })
);

export const OperationSelectOptionSchema: z.ZodType<OperationSelectOption> = z.union([
  OperationSelectOptionCustomSchema,
  OperationSelectOptionAbilityBlockSchema,
  OperationSelectOptionSpellSchema,
  OperationSelectOptionLanguageSchema,
  OperationSelectOptionAdjValueSchema,
]);

export const OperationResultSchema: z.ZodType<OperationResult> = z.lazy(() =>
  z
    .object({
      selection: z
        .object({
          id: z.string(),
          title: z.string().optional(),
          description: z.string().optional(),
          options: z.array(ObjectWithUUIDSchema),
          abilityBlockType: AbilityBlockTypeSchema.optional(),
          skillAdjustment: ExtendedProficiencyTypeSchema.optional(),
          aliases: SelectionResultAliasesSchema.optional(),
        })
        .optional(),
      result: z
        .object({
          source: ObjectWithUUIDSchema.optional(),
          results: z.array(z.lazy(() => OperationResultSchema)),
        })
        .optional(),
    })
    .nullable()
);

// ─── InjectedSelectOption ─────────────────────────────────────────────────────

export const InjectedSelectOptionSchema = z.object({
  opId: z.string(),
  option: OperationSelectOptionCustomSchema,
});
export type InjectedSelectOption = z.infer<typeof InjectedSelectOptionSchema>;
