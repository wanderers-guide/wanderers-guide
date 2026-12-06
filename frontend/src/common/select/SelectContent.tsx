/* eslint-disable react-refresh/only-export-components */
import { characterState } from '@atoms/characterAtoms';
import { creatureDrawerState, drawerState } from '@atoms/navAtoms';
import { ActionSymbol } from '@common/Actions';
import { BuyItemButton } from '@common/BuyItemButton';
import TraitsDisplay from '@common/TraitsDisplay';
import {
  fetchContentAll,
  fetchContentById,
  getCachedContent,
  getDefaultSources,
  getDefaultSourcesKey,
} from '@content/content-store';
import { fetchHazards } from '@content/hazards';
import { isActionCost } from '@content/content-utils';
import { compileTraits, isItemArchaic } from '@items/inv-utils';
import { getArmorGradeView, getEffectiveItemLevel } from '@items/armor-grade-view';
import {
  ActionIcon,
  Avatar,
  Badge,
  Box,
  Button,
  ButtonProps,
  Center,
  FocusTrap,
  Group,
  Indicator,
  Loader,
  Menu,
  Pagination,
  ScrollArea,
  Stack,
  Tabs,
  Text,
  TextInput,
  ThemeIcon,
  Title,
  rem,
  useMantineTheme,
} from '@mantine/core';
import { useDebouncedValue, useDidUpdate, useElementSize, useHover, useMergedRef } from '@mantine/hooks';
import { ContextModalProps, modals, openContextModal } from '@mantine/modals';
import { getAdjustedAncestryOperations } from '@operations/operation-controller';
import { ObjectWithUUID, getSelectedCustomOption } from '@operations/operation-utils';
import {
  IconAdjustments,
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconDots,
  IconSearch,
  IconTransform,
  IconTrash,
  IconX,
  IconZoomCheck,
  IconZoomQuestion,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useQuietRetry } from '@utils/use-quiet-retry';
import { DrawerType, GenericData } from '@schemas/index';
import { OperationSelectOptionCustom } from '@schemas/operations';
import { ExtendedProficiencyType, ProficiencyType, VariableListStr, VariableProf } from '@schemas/variables';
import { isPhoneSized } from '@utils/mobile-responsive';
import { pluralize, toLabel } from '@utils/strings';
import { hasArchetypeClassFeatTraits, hasTraitType } from '@utils/traits';
import { getStatBlockDisplay, getStatDisplay } from '@variables/initial-stats-display';
import { meetsPrerequisites } from '@variables/prereq-detection';
import { getFinalProfValue } from '@variables/variable-helpers';
import { previewSkillAdjustment, SkillSelectionPreviewSchema } from '@variables/skill-progression';
import {
  getAllAncestryTraitVariables,
  getAllArchetypeTraitVariables,
  getAllAttributeVariables,
  getAllClassTraitVariables,
  getVariable,
} from '@variables/variable-manager';
import {
  compileProficiencyType,
  isProficiencyType,
  maxProficiencyType,
  nextProficiencyType,
  prevProficiencyType,
} from '@variables/variable-utils';
import * as JsSearch from 'js-search';
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import { FeatActiveFilterStrip, FeatFilterToolbarControls } from './FeatFilterControls';
import {
  countSecondaryFeatFilters,
  DEFAULT_SECONDARY_FEAT_FILTERS,
  extractFeatFilterFacets,
  FeatFilterFacets,
  FeatFilterState,
  matchesFeatFilters,
  SecondaryFeatFilterState,
} from './filters';
import {
  AbilityBlock,
  AbilityBlockType,
  Ancestry,
  Archetype,
  Background,
  Class,
  ClassArchetype,
  ContentType,
  Creature,
  Hazard,
  Item,
  Language,
  Spell,
  Trait,
  VersatileHeritage,
} from '@schemas/content';
import { adjustCreature } from '@utils/creature';
import { intersection, isNumber } from 'lodash-es';
import { getEntityLevel } from '@utils/entity-utils';
import { AdvancedSearchModal, FiltersParams } from '@modals/AdvancedSearchModal';
import {
  IMPRINT_BG_COLOR,
  IMPRINT_BG_COLOR_HOVER,
  IMPRINT_BG_COLOR_HOVER_2,
  IMPRINT_BORDER_COLOR,
} from '@constants/data';

/** Picker-only kinds can share a content table without sharing its living-entity schema. */
export type SelectContentType = ContentType | 'hazard';

/** Persists the user's one-click "Prereqs met" toggle across feat selections. */
const featFilterPrereqsOnlyAtom = atomWithStorage<boolean>('wg-feat-filter-prereqs-met', false);

function hasRankedSpellOptions(type: SelectContentType, options: Record<string, any>[] | undefined): boolean {
  return (
    type === 'spell' &&
    !!options?.length &&
    options.every(
      (option) => option._select_uuid === `${option.id}:${option.rank}` || option._meta_data?.dailyPreparation === true
    )
  );
}

export function SelectContentButton<T extends Record<string, any> = Record<string, any>>(props: {
  type: ContentType;
  onClick: (option: T) => void;
  onClear?: () => void;
  selectedId?: number;
  selectedOptionUUID?: string;
  options?: {
    overrideOptions?: T[];
    overrideLabel?: string;
    abilityBlockType?: AbilityBlockType;
    skillAdjustment?: ExtendedProficiencyType;
    filterFn?: (option: T) => boolean;
    advancedPresetFilters?: Partial<FiltersParams>;
    showButton?: boolean;
    includeOptions?: boolean;
    description?: ReactNode;
  };
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);
  const [selected, setSelected] = useState<T | undefined>();
  const pendingSelection = useRef<{ previousId: unknown; nextId: unknown; dailyPreparation: boolean } | null>(null);
  const usesRankedIdentity =
    props.selectedOptionUUID !== undefined || hasRankedSpellOptions(props.type, props.options?.overrideOptions);
  const selectedIdentity = usesRankedIdentity ? props.selectedOptionUUID : props.selectedId;

  // Keep an optimistic choice until its parent accepts it or sends a different value.
  useEffect(() => {
    (async () => {
      const pending = pendingSelection.current;
      if (pending) {
        if (
          pending.dailyPreparation &&
          !props.options?.overrideOptions?.some(
            (option) => option._meta_data?.dailyPreparation === true && option._select_uuid === pending.nextId
          )
        ) {
          // Rest can expire an optimistic choice while the parent selection is still unset.
          pendingSelection.current = null;
          setSelected(undefined);
        } else if (selectedIdentity === pending.nextId) {
          pendingSelection.current = null;
        } else if (selectedIdentity === pending.previousId) {
          return;
        } else {
          pendingSelection.current = null;
        }
      }

      // If they're the same, no need to do anything
      if (selectedIdentity === (usesRankedIdentity ? selected?._select_uuid : selected?.id)) {
        return;
      }

      if (!selectedIdentity) {
        setSelected(undefined);
        return;
      }

      if (!usesRankedIdentity && isNumber(props.selectedId)) {
        const content = await fetchContentById<T>(props.type, props.selectedId);
        if (content) {
          setSelected(content);
          return;
        }
      }

      if (props.options?.overrideOptions) {
        const option = props.options.overrideOptions.find(
          // @ts-ignore
          (option) => (usesRankedIdentity ? option._select_uuid : option.id) === selectedIdentity
        );
        if (option) {
          setSelected(option);
          return;
        }
      }
    })();
  }, [
    selected?.id,
    selected?._select_uuid,
    props.selectedId,
    props.selectedOptionUUID,
    selectedIdentity,
    usesRankedIdentity,
    props.type,
    props.options?.overrideOptions,
  ]);

  const typeName = toLabel(props.options?.abilityBlockType || props.type);

  const label = selected ? selected.name : (props.options?.overrideLabel ?? `Select ${typeName}`);

  const onSelect = () => {
    selectContent<T>(
      props.type,
      (option) => {
        pendingSelection.current = {
          previousId: selectedIdentity,
          nextId: usesRankedIdentity ? option._select_uuid : option.id,
          dailyPreparation: option._meta_data?.dailyPreparation === true,
        };
        setSelected(option);
        props.onClick(option);
      },
      {
        overrideOptions: props.options?.overrideOptions as Record<string, any>[],
        overrideLabel: props.options?.overrideLabel,
        abilityBlockType: props.options?.abilityBlockType,
        skillAdjustment: props.options?.skillAdjustment,
        // @ts-ignore
        selectedId: selected?.id,
        ...(usesRankedIdentity ? { selectedOptionUUID: selected?._select_uuid } : {}),
        // @ts-ignore
        filterFn: props.options?.filterFn,
        showButton: props.options?.showButton,
        includeOptions: props.options?.includeOptions,
        advancedPresetFilters: props.options?.advancedPresetFilters,
        description: props.options?.description,
      }
    );
  };

  const drawerType: DrawerType = props.options?.abilityBlockType ?? props.type;
  const customSelect =
    props.options?.overrideOptions &&
    props.options.overrideOptions.length > 0 &&
    props.options.overrideOptions[0]._custom_select;
  const hideSwitch = drawerType === 'ability-block' && !customSelect;
  const showLongName = drawerType === 'ability-block';

  const onView = () => {
    if (customSelect) {
      openDrawer({
        type: 'generic',
        data: selected,
        extra: { addToHistory: true },
      });
    } else {
      openDrawer({
        type: drawerType,
        data: { id: selected?.id },
        extra: { addToHistory: true },
      });
    }
  };

  return (
    <Button.Group className='selection-choice-base'>
      <Button
        className={selected ? 'selection-choice-selected' : 'selection-choice-unselected'}
        variant={selected ? 'light' : 'filled'}
        size='compact-sm'
        radius='xl'
        w={showLongName ? undefined : 160}
        miw={showLongName ? 140 : undefined}
        onClick={() => {
          if (selected && !hideSwitch) {
            onView();
          } else {
            onSelect();
          }
        }}
      >
        {label}
      </Button>
      {selected && (
        <>
          {!hideSwitch && (
            <Button
              variant='light'
              size='compact-sm'
              radius='xl'
              onClick={() => {
                onSelect();
              }}
              style={{
                borderLeft: '1px solid',
              }}
            >
              <IconTransform size='0.9rem' />
            </Button>
          )}
          {props.onClear && (
            <Button
              aria-label={`Clear ${typeName.toLowerCase()} selection`}
              variant='light'
              size='compact-sm'
              radius='xl'
              onClick={() => {
                pendingSelection.current = { previousId: selectedIdentity, nextId: undefined, dailyPreparation: false };
                setSelected(undefined);
                props.onClear?.();
              }}
              style={{
                borderLeft: '1px solid',
              }}
            >
              <IconX size='1rem' />
            </Button>
          )}
        </>
      )}
    </Button.Group>
  );
}

/** Open the shared content picker, including read-only hazards stored in the creature table. */
export function selectContent<T = Record<string, any>>(
  type: SelectContentType,
  onClick?: (option: T) => void,
  options?: {
    overrideOptions?: Record<string, any>[];
    overrideLabel?: string;
    abilityBlockType?: AbilityBlockType;
    skillAdjustment?: ExtendedProficiencyType;
    selectedId?: number;
    selectedOptionUUID?: string;
    filterFn?: (option: Record<string, any>) => boolean;
    advancedPresetFilters?: Partial<FiltersParams>;
    showButton?: boolean;
    includeOptions?: boolean;
    zIndex?: number;
    description?: ReactNode;
  }
) {
  let label = `Select ${toLabel(options?.abilityBlockType || type)}`;
  if (options?.overrideLabel) label = options.overrideLabel;

  openContextModal({
    modal: 'selectContent',
    title: (
      <Title order={3} component='span' style={{ display: 'block' }}>
        {label}
      </Title>
    ),
    zIndex: options?.zIndex ?? 499,
    innerProps: {
      type,
      onClick: onClick ? (option: any) => onClick(option as T) : undefined,
      options,
    },
  });
}

export default function SelectContentModal({
  context,
  id,
  innerProps,
}: ContextModalProps<{
  type: SelectContentType;
  onClick?: (option: Record<string, any>) => void;
  options?: {
    overrideOptions?: Record<string, any>[];
    abilityBlockType?: AbilityBlockType;
    skillAdjustment?: ExtendedProficiencyType;
    selectedId?: number;
    selectedOptionUUID?: string;
    filterFn?: (option: Record<string, any>) => boolean;
    advancedPresetFilters?: Partial<FiltersParams>;
    showButton?: boolean;
    includeOptions?: boolean;
    zIndex?: number;
    description?: ReactNode;
  };
}>) {
  const theme = useMantineTheme();
  const character = useAtomValue(characterState);
  const creatureDrawer = useAtomValue(creatureDrawerState);
  const contentDrawer = useAtomValue(drawerState);
  const creaturePreviewAbove =
    !!creatureDrawer && (creatureDrawer.data.previewZIndex ?? 99) > (innerProps.options?.zIndex ?? 499);
  const hazardPreviewAbove =
    innerProps.type === 'hazard' &&
    !!contentDrawer &&
    (contentDrawer.data.zIndex ?? 1000) > (innerProps.options?.zIndex ?? 499);

  useEffect(() => {
    if (innerProps.type === 'creature') {
      context.updateContextModal({ modalId: id, closeOnEscape: !creaturePreviewAbove });
    } else if (innerProps.type === 'hazard') {
      // A preview and its linked drawers own Escape and focus until they are closed.
      context.updateContextModal({ modalId: id, closeOnEscape: !hazardPreviewAbove, trapFocus: !hazardPreviewAbove });
    }
  }, [context.updateContextModal, creaturePreviewAbove, hazardPreviewAbove, id, innerProps.type]);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchQueryDebounced] = useDebouncedValue(searchQuery, 200);
  const [advancedSearchOpen, setAdvancedSearchOpen] = useState(false);

  const isFeatPicker = innerProps.options?.abilityBlockType === 'feat';
  const canFilterByPrereqs =
    isFeatPicker && Boolean(character) && getVariable('CHARACTER', 'PAGE_CONTEXT')?.value === 'CHARACTER-BUILDER';
  const [onlyPrereqsMet, setOnlyPrereqsMet] = useAtom(featFilterPrereqsOnlyAtom);
  const [secondaryFeatFilters, setSecondaryFeatFilters] = useState<SecondaryFeatFilterState>(
    DEFAULT_SECONDARY_FEAT_FILTERS
  );
  const [featFacets, setFeatFacets] = useState<FeatFilterFacets>({ levels: [], traitIds: [] });

  const featFilters = useMemo<FeatFilterState>(
    () => ({
      onlyPrereqsMet: canFilterByPrereqs ? onlyPrereqsMet : false,
      actions: secondaryFeatFilters.actions,
      levels: secondaryFeatFilters.levels,
      traitIds: secondaryFeatFilters.traitIds,
    }),
    [canFilterByPrereqs, onlyPrereqsMet, secondaryFeatFilters]
  );

  const hasActiveSecondaryFilters = countSecondaryFeatFilters(secondaryFeatFilters) > 0;

  const handleFeatFacetsChange = useCallback((next: FeatFilterFacets) => {
    setFeatFacets((prev) => {
      if (
        prev.levels.length === next.levels.length &&
        prev.traitIds.length === next.traitIds.length &&
        prev.levels.every((value, idx) => value === next.levels[idx]) &&
        prev.traitIds.every((value, idx) => value === next.traitIds[idx])
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const getMergedFilterFn = () => {
    const newFilterFn = (option: Record<string, any>) => {
      return innerProps.options?.filterFn ? innerProps.options.filterFn(option) : true;
    };
    return newFilterFn;
  };

  const typeName = toLabel(innerProps.options?.abilityBlockType || innerProps.type);

  const getSelectionContents = (selectionOptions: React.ReactNode) => {
    return (
      <Stack gap={8}>
        <Group wrap='nowrap' gap={6}>
          <FocusTrap active={!hazardPreviewAbove}>
            <TextInput
              data-autofocus
              style={{ flex: 1, minWidth: 0 }}
              leftSection={<IconSearch size='0.9rem' />}
              placeholder={`Search ${pluralize(typeName.toLowerCase())}`}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              rightSection={
                searchQuery.trim() ? (
                  <ActionIcon
                    variant='subtle'
                    size='md'
                    color='gray'
                    radius='xl'
                    aria-label='Clear search'
                    onClick={() => {
                      setSearchQuery('');
                    }}
                  >
                    <IconX size='1.2rem' stroke={2} />
                  </ActionIcon>
                ) : undefined
              }
              styles={{
                input: {
                  borderColor: searchQuery.trim().length > 0 ? theme.colors['guide'][8] : undefined,
                },
              }}
            />
          </FocusTrap>
          {isFeatPicker && (
            <FeatFilterToolbarControls
              filters={featFilters}
              facets={featFacets}
              canFilterByPrereqs={canFilterByPrereqs}
              onTogglePrereqsMet={() => setOnlyPrereqsMet((prev) => !prev)}
              onChangeSecondary={setSecondaryFeatFilters}
            />
          )}
          {innerProps.options?.advancedPresetFilters && (
            <>
              <ActionIcon
                size='lg'
                variant='light'
                radius='md'
                aria-label='Advanced Search'
                color='gray'
                onClick={() => {
                  setAdvancedSearchOpen(true);
                }}
              >
                <IconAdjustments size='1rem' stroke={1.5} />
              </ActionIcon>
              <AdvancedSearchModal
                opened={advancedSearchOpen}
                presetFilters={innerProps.options?.advancedPresetFilters}
                onSelect={
                  innerProps.onClick
                    ? (option) => {
                        innerProps.onClick!(option);
                        context.closeModal(id);
                      }
                    : undefined
                }
                onClose={() => {
                  setAdvancedSearchOpen(false);
                  context.closeModal(id);
                }}
              />
            </>
          )}
        </Group>

        {isFeatPicker && (
          <FeatActiveFilterStrip
            filters={secondaryFeatFilters}
            onChangeSecondary={setSecondaryFeatFilters}
          />
        )}

        {selectionOptions}
      </Stack>
    );
  };

  /// Handle Class Feats ///

  const [classFeatTab, setClassFeatTab] = useState<string | null>('class-feat');
  const isClassFeat = useMemo(() => {
    if (innerProps.options?.abilityBlockType !== 'feat') return false;

    // Copied class features can still select the original class's feats in a homebrew class.
    const classTraitIds = [
      ...getAllClassTraitVariables('CHARACTER').map((v) => v.value),
      ...getCachedContent<Trait>('trait')
        .filter((trait) => trait.meta_data?.class_trait)
        .map((trait) => trait.id),
    ];
    const options = innerProps.options?.overrideOptions ?? [];
    if (options.length === 0) return false;
    if (classTraitIds.length === 0) return false;

    // Check if all of the selection options contain at least one of the class traits
    for (const option of options) {
      if (intersection(classTraitIds, option.traits ?? []).length === 0) {
        return false;
      }
    }

    return true;
  }, [innerProps.options?.abilityBlockType, innerProps.options?.overrideOptions]);
  const classFeatSourceLevel =
    innerProps.options?.overrideOptions && innerProps.options?.overrideOptions.length > 0
      ? innerProps.options?.overrideOptions?.[0]?._source_level
      : 0;

  const { data: selectedClassFeat } = useQuery({
    queryKey: [`select-content-selected-class-feat`, { selectedId: innerProps.options?.selectedId }],
    queryFn: async ({ queryKey }) => {
      // @ts-ignore

      const [_key, { selectedId }] = queryKey;
      return await fetchContentById<AbilityBlock>('ability-block', selectedId ?? -1);
    },
    enabled: !!innerProps.options?.selectedId && isClassFeat,
  });

  useEffect(() => {
    if (!selectedClassFeat) return;

    if (hasTraitType('DEDICATION', selectedClassFeat.traits ?? undefined)) {
      setClassFeatTab('add-dedication');
    } else if (
      intersection(getAllArchetypeTraitVariables('CHARACTER').map((v) => v.value) ?? [], selectedClassFeat.traits ?? [])
        .length > 0
    ) {
      setClassFeatTab('archetype-feat');
    } else {
      setClassFeatTab('class-feat');
    }
  }, [selectedClassFeat]);

  /// ------------------ ///

  /// Handle Versatile Heritages ///

  const [versHeritageTab, setVersHeritageTab] = useState<string | null>('ancestry-heritage');
  const isHeritage = useMemo(() => {
    // Do all this because sometimes we can have a heritage select that isn't abilityBlockType === 'heritage'
    if (innerProps.options?.abilityBlockType === 'feat') return false;

    const ancestryTraitIds = getAllAncestryTraitVariables('CHARACTER').map((v) => v.value) ?? [];
    const options = innerProps.options?.overrideOptions ?? [];
    if (options.length === 0) return false;
    if (ancestryTraitIds.length === 0) return false;

    // Check if all of the selection options contain at least one of the ancestry traits
    for (const option of options) {
      if (intersection(ancestryTraitIds, option.traits ?? []).length === 0) {
        return false;
      }
    }

    return true;
  }, [innerProps.options?.overrideOptions, innerProps.options?.abilityBlockType]);

  const { data: versHeritageData } = useQuery({
    queryKey: [
      `select-content-vers-heritage-data`,
      { selectedId: innerProps.options?.selectedId, sources: getDefaultSourcesKey('PAGE') },
    ],
    queryFn: async ({ queryKey }) => {
      // @ts-ignore

      const [_key, { selectedId }] = queryKey;
      const heritage = await fetchContentById<AbilityBlock>('ability-block', selectedId ?? -1);
      const versHeritages = await fetchContentAll<VersatileHeritage>('versatile-heritage', getDefaultSources('PAGE'));
      return {
        heritage,
        versHeritages,
      };
    },
    enabled: isHeritage,
  });

  useEffect(() => {
    if (!versHeritageData) return;
    const verHeritage = versHeritageData.versHeritages.find((v) => v.heritage_id === versHeritageData.heritage?.id);
    if (verHeritage) {
      setVersHeritageTab('versatile-heritage');
    } else {
      setVersHeritageTab('ancestry-heritage');
    }
  }, [versHeritageData]);

  return (
    <Stack>
      {innerProps.options?.description}
      <Box style={{ position: 'relative', height: isClassFeat || isHeritage ? 530 : 470 }}>
        {isClassFeat && (
          <Tabs value={classFeatTab} onChange={setClassFeatTab}>
            <Tabs.List grow mb={10}>
              <Tabs.Tab value='class-feat'>Class Feats</Tabs.Tab>
              <Tabs.Tab value='archetype-feat'>Archetype Feats</Tabs.Tab>
              <Tabs.Tab value='add-dedication'>Add Dedication</Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value='class-feat'>
              <Box>
                {getSelectionContents(
                  <SelectionOptions
                    type={innerProps.type}
                    abilityBlockType={innerProps.options?.abilityBlockType}
                    skillAdjustment={innerProps.options?.skillAdjustment}
                    selectedId={innerProps.options?.selectedId}
                    overrideOptions={innerProps.options?.overrideOptions}
                    searchQuery={searchQueryDebounced}
                    onClick={
                      innerProps.onClick
                        ? (option) => {
                            innerProps.onClick!(option);
                            context.closeModal(id);
                          }
                        : undefined
                    }
                    filterFn={getMergedFilterFn()}
                    featFilters={featFilters}
                    onFeatFacetsChange={handleFeatFacetsChange}
                    listHeight={hasActiveSecondaryFilters ? 336 : undefined}
                    includeOptions={innerProps.options?.includeOptions}
                    showButton={innerProps.options?.showButton}
                    limitSelectedOptions={true}
                  />
                )}
              </Box>
            </Tabs.Panel>

            <Tabs.Panel value='archetype-feat'>
              <Box>
                {getSelectionContents(
                  <SelectionOptions
                    type='ability-block'
                    abilityBlockType='feat'
                    selectedId={innerProps.options?.selectedId}
                    searchQuery={searchQueryDebounced}
                    onClick={
                      innerProps.onClick
                        ? (option) => {
                            innerProps.onClick!({
                              ...option,
                              // Need this for selection ops to work correctly
                              // since we're not using the override options
                              _select_uuid: `${option.id}`,
                              _content_type: 'ability-block',
                            } satisfies ObjectWithUUID);
                            context.closeModal(id);
                          }
                        : undefined
                    }
                    filterFn={(option) =>
                      hasArchetypeClassFeatTraits(
                        option.traits,
                        getAllArchetypeTraitVariables('CHARACTER').map((v) => v.value)
                      ) && option.level <= classFeatSourceLevel
                    }
                    featFilters={featFilters}
                    onFeatFacetsChange={handleFeatFacetsChange}
                    listHeight={hasActiveSecondaryFilters ? 336 : undefined}
                    includeOptions={innerProps.options?.includeOptions}
                    showButton={innerProps.options?.showButton}
                    limitSelectedOptions={true}
                  />
                )}
              </Box>
            </Tabs.Panel>

            <Tabs.Panel value='add-dedication'>
              <Box>
                {getSelectionContents(
                  <SelectionOptions
                    type='ability-block'
                    abilityBlockType='feat'
                    selectedId={innerProps.options?.selectedId}
                    searchQuery={searchQueryDebounced}
                    onClick={
                      innerProps.onClick
                        ? (option) => {
                            innerProps.onClick!({
                              ...option,
                              // Need this for selection ops to work correctly
                              // since we're not using the override options
                              _select_uuid: `${option.id}`,
                              _content_type: 'ability-block',
                            } satisfies ObjectWithUUID);
                            context.closeModal(id);
                          }
                        : undefined
                    }
                    filterFn={(option) =>
                      hasTraitType('DEDICATION', option.traits) && option.level <= classFeatSourceLevel
                    }
                    featFilters={featFilters}
                    onFeatFacetsChange={handleFeatFacetsChange}
                    listHeight={hasActiveSecondaryFilters ? 336 : undefined}
                    includeOptions={innerProps.options?.includeOptions}
                    showButton={innerProps.options?.showButton}
                    limitSelectedOptions={true}
                  />
                )}
              </Box>
            </Tabs.Panel>
          </Tabs>
        )}

        {isHeritage && (
          <Tabs value={versHeritageTab} onChange={setVersHeritageTab}>
            <Tabs.List grow mb={10}>
              <Tabs.Tab value='ancestry-heritage'>Ancestry Heritages</Tabs.Tab>
              <Tabs.Tab value='versatile-heritage'>Versatile Heritages</Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value='ancestry-heritage'>
              <Box>
                {getSelectionContents(
                  <SelectionOptions
                    type={innerProps.type}
                    abilityBlockType={innerProps.options?.abilityBlockType}
                    skillAdjustment={innerProps.options?.skillAdjustment}
                    selectedId={innerProps.options?.selectedId}
                    overrideOptions={innerProps.options?.overrideOptions}
                    searchQuery={searchQueryDebounced}
                    onClick={
                      innerProps.onClick
                        ? (option) => {
                            innerProps.onClick!(option);
                            context.closeModal(id);
                          }
                        : undefined
                    }
                    filterFn={(option) =>
                      getMergedFilterFn() && !versHeritageData?.versHeritages.find((v) => v.heritage_id === option.id)
                    }
                    includeOptions={innerProps.options?.includeOptions}
                    showButton={innerProps.options?.showButton}
                    limitSelectedOptions={true}
                  />
                )}
              </Box>
            </Tabs.Panel>

            <Tabs.Panel value='versatile-heritage'>
              <Box>
                {getSelectionContents(
                  <SelectionOptions
                    type='ability-block'
                    abilityBlockType='heritage'
                    selectedId={innerProps.options?.selectedId}
                    searchQuery={searchQueryDebounced}
                    onClick={
                      innerProps.onClick
                        ? (option) => {
                            innerProps.onClick!({
                              ...option,
                              // Need this for selection ops to work correctly
                              // since we're not using the override options
                              _select_uuid: `${option.id}`,
                              _content_type: 'ability-block',
                            } satisfies ObjectWithUUID);
                            context.closeModal(id);
                          }
                        : undefined
                    }
                    filterFn={(option) => !!versHeritageData?.versHeritages.find((v) => v.heritage_id === option.id)}
                    includeOptions={innerProps.options?.includeOptions}
                    showButton={innerProps.options?.showButton}
                    limitSelectedOptions={true}
                  />
                )}
              </Box>
            </Tabs.Panel>
          </Tabs>
        )}

        {!(isClassFeat || isHeritage) && (
          <Box>
            {getSelectionContents(
              <SelectionOptions
                type={innerProps.type}
                abilityBlockType={innerProps.options?.abilityBlockType}
                skillAdjustment={innerProps.options?.skillAdjustment}
                selectedId={innerProps.options?.selectedId}
                overrideOptions={innerProps.options?.overrideOptions}
                selectedOptionUUID={innerProps.options?.selectedOptionUUID}
                searchQuery={searchQueryDebounced}
                onClick={
                  innerProps.onClick
                    ? (option) => {
                        innerProps.onClick!(option);
                        context.closeModal(id);
                      }
                    : undefined
                }
                filterFn={getMergedFilterFn()}
                featFilters={isFeatPicker ? featFilters : undefined}
                onFeatFacetsChange={isFeatPicker ? handleFeatFacetsChange : undefined}
                listHeight={isFeatPicker && hasActiveSecondaryFilters ? 336 : undefined}
                includeOptions={innerProps.options?.includeOptions}
                showButton={innerProps.options?.showButton}
                limitSelectedOptions={!!innerProps.options?.overrideOptions}
                creaturePreviewZIndex={(innerProps.options?.zIndex ?? 499) + 1}
              />
            )}
          </Box>
        )}
      </Box>
    </Stack>
  );
}

function SelectionOptions(props: {
  searchQuery: string;
  type: SelectContentType;
  skillAdjustment?: ExtendedProficiencyType;
  abilityBlockType?: AbilityBlockType;
  sourceId?: number | 'all';
  onClick?: (option: Record<string, any>) => void;
  selectedId?: number;
  selectedOptionUUID?: string;
  overrideOptions?: Record<string, any>[];
  filterFn?: (option: Record<string, any>) => boolean;
  featFilters?: FeatFilterState;
  onFeatFacetsChange?: (facets: FeatFilterFacets) => void;
  listHeight?: number;
  advancedPresetFilters?: Partial<FiltersParams>;
  includeOptions?: boolean;
  showButton?: boolean;
  limitSelectedOptions: boolean;
  creaturePreviewZIndex?: number;
}) {
  // Read character to honor `auto_detect_prerequisites`. When the user has
  // enabled prereq detection on a feat selector, we sort feats they qualify
  // for ahead of feats they don't.
  const character = useAtomValue(characterState);
  const sortByPrereqs = props.abilityBlockType === 'feat' && (character?.options?.auto_detect_prerequisites ?? false);

  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: [
      `select-content-options-${props.type}`,
      {
        sourceId: props.sourceId,
        // Default sources only matter when no specific source is pinned (mirrors the queryFn's fallback)
        sources: props.sourceId === 'all' || !props.sourceId ? getDefaultSourcesKey('PAGE') : null,
      },
    ],
    queryFn: async () => {
      const sources = props.sourceId === 'all' || !props.sourceId ? getDefaultSources('PAGE') : [props.sourceId];
      // Hazard records never enter the creature cache or its living-entity validation.
      return props.type === 'hazard' ? fetchHazards(sources) : ((await fetchContentAll(props.type, sources)) ?? null);
    },
    refetchOnMount: true,
    //enabled: !props.overrideOptions, Run even for override options to update JsSearch
  });
  useQuietRetry(isError && !isFetching && !props.overrideOptions, refetch);
  let options = useMemo<Record<string, any>[]>(() => (data ? [...data.values()] : []), [data]);
  if (props.overrideOptions) options = props.overrideOptions;
  options = options.filter((d) => d).filter(props.filterFn ? props.filterFn : () => true);

  // Filter options based on source
  if (props.sourceId !== undefined && props.sourceId !== 'all') {
    options = options.filter((option) => option.content_source_id === props.sourceId);
  }

  // Filter by ability block type
  if (props.abilityBlockType) {
    options = options.filter((option) => option.type === props.abilityBlockType);
  } else {
    // An ability block type is required for ability blocks
    if (props.type === 'ability-block' && (!props.overrideOptions || props.overrideOptions.length === 0)) {
      options = [];
    }
  }

  // Filter out already selected feats
  if (props.limitSelectedOptions && props.abilityBlockType === 'feat') {
    const featIds = getVariable<VariableListStr>('CHARACTER', 'FEAT_IDS')?.value.map((v) => parseInt(v)) ?? [];
    options = options.filter((option) => !featIds.includes(option.id) || option.meta_data?.can_select_multiple_times);
  }

  // Filter out already selected languages
  if (
    props.limitSelectedOptions &&
    props.overrideOptions &&
    props.overrideOptions.length > 0 &&
    props.overrideOptions[0]._content_type === 'language'
  ) {
    const languageIds = getVariable<VariableListStr>('CHARACTER', 'LANGUAGE_IDS')?.value.map((v) => parseInt(v)) ?? [];
    options = options.filter((option) => !languageIds.includes(option.id));
  }

  // Report available levels and traits from the eligible slot options before user filters
  // so the filter popover always reflects every choice present in the current slot/tab.
  const { onFeatFacetsChange } = props;
  const eligibleFacets = useMemo(
    () => (onFeatFacetsChange ? extractFeatFilterFacets(options) : null),
    [options, onFeatFacetsChange]
  );

  useEffect(() => {
    if (onFeatFacetsChange && eligibleFacets) {
      onFeatFacetsChange(eligibleFacets);
    }
  }, [onFeatFacetsChange, eligibleFacets]);

  const totalBeforeFeatFilters = options.length;
  if (props.featFilters) {
    options = options.filter((option) => matchesFeatFilters(option, props.featFilters!));
  }

  // Build from this render's eligible options. An effect leaves an already typed
  // query empty when content arrives, and an accumulating index retains removed choices.
  const filteredOptions = useMemo(() => {
    if (!props.searchQuery) return [...options];
    const rankedSpellOptions = props.overrideOptions !== undefined && hasRankedSpellOptions(props.type, options);
    const search = new JsSearch.Search(rankedSpellOptions ? '_select_uuid' : 'id');
    search.addIndex('name');
    search.addDocuments(options);
    return search.search(props.searchQuery) as Record<string, any>[];
  }, [options, props.searchQuery, props.type, props.overrideOptions]);

  // Pre-compute the prereq-met rank per option once (rather than re-running
  // `meetsPrerequisites` on every comparator call). Lower rank = better fit:
  // FULLY (0) → PARTIALLY (1) → UNKNOWN/null (2) → NOT (3). Items with no
  // prerequisites are treated as fully met since they always qualify.
  const prereqRank = new Map<number, number>();
  if (sortByPrereqs) {
    for (const opt of filteredOptions) {
      if (!opt.prerequisites || opt.prerequisites.length === 0) {
        prereqRank.set(opt.id, 0);
        continue;
      }
      const r = meetsPrerequisites('CHARACTER', opt.prerequisites).result;
      prereqRank.set(opt.id, r === 'FULLY' ? 0 : r === 'PARTIALLY' ? 1 : r === 'NOT' ? 3 : 2);
    }
  }

  // Sort by level/rank, then prereqs-met (when enabled for feats), then name
  filteredOptions.sort((a, b) => {
    const aLevel = props.type === 'item' ? getEffectiveItemLevel(a as Item) : a.level;
    const bLevel = props.type === 'item' ? getEffectiveItemLevel(b as Item) : b.level;
    if (aLevel !== undefined && bLevel !== undefined) {
      if (aLevel !== bLevel) {
        // Sort greatest first if it's overrideOptions
        if (props.overrideOptions) {
          return bLevel - aLevel;
        } else {
          return aLevel - bLevel;
        }
      }
    } else if (a.rank !== undefined && b.rank !== undefined) {
      if (a.rank !== b.rank) {
        // Sort greatest first if it's overrideOptions
        if (props.overrideOptions) {
          return b.rank - a.rank;
        } else {
          return a.rank - b.rank;
        }
      }
    }
    if (sortByPrereqs) {
      const diff = (prereqRank.get(a.id) ?? 2) - (prereqRank.get(b.id) ?? 2);
      if (diff !== 0) return diff;
    }
    return (a.name ?? '').localeCompare(b.name ?? '');
  });

  const featFilterActive = Boolean(
    props.featFilters &&
      (props.featFilters.onlyPrereqsMet || countSecondaryFeatFilters(props.featFilters) > 0)
  );
  const footerSummary = useMemo(() => {
    if (!featFilterActive || totalBeforeFeatFilters === 0) return undefined;
    return `${filteredOptions.length} of ${totalBeforeFeatFilters}`;
  }, [featFilterActive, totalBeforeFeatFilters, filteredOptions.length]);

  return (
    <SelectionOptionsInner
      options={filteredOptions}
      type={props.type}
      skillAdjustment={props.skillAdjustment}
      abilityBlockType={props.abilityBlockType}
      isLoading={!props.overrideOptions && !data && (isFetching || isError)}
      onClick={props.onClick}
      selectedId={props.selectedId}
      selectedOptionUUID={props.selectedOptionUUID}
      showButton={props.showButton}
      includeOptions={props.includeOptions}
      creaturePreviewZIndex={props.creaturePreviewZIndex}
      h={props.listHeight}
      footerSummary={footerSummary}
      hasActiveFilters={featFilterActive}
    />
  );
}

export function SelectionOptionsInner(props: {
  options: Record<string, any>[];
  type: SelectContentType;
  skillAdjustment?: ExtendedProficiencyType;
  abilityBlockType?: AbilityBlockType;
  isLoading: boolean;
  onClick?: (option: Record<string, any>) => void;
  selectedId?: number;
  selectedOptionUUID?: string;
  includeOptions?: boolean;
  showButton?: boolean;
  creaturePreviewZIndex?: number;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
  h?: number;
  footerSummary?: string;
  hasActiveFilters?: boolean;
}) {
  const NUM_PER_PAGE = 20;
  const [activePage, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
    scrollToTop();
  }, [props.options.length]);

  const viewport = useRef<HTMLDivElement>(null);
  const scrollToTop = () => viewport.current?.scrollTo({ top: 0 });

  const typeName = toLabel(props.abilityBlockType || props.type);
  if (!props.isLoading && props.options.length === 0) {
    return (
      <Stack align='center' gap={4} pt='lg'>
        <Text fz='md' c='dimmed' ta='center' fs='italic'>
          No {pluralize(typeName.toLowerCase())} found!
        </Text>
        {props.hasActiveFilters && (
          <Text fz='xs' c='dimmed' ta='center'>
            Try adjusting or clearing your active filters.
          </Text>
        )}
      </Stack>
    );
  }

  return (
    <>
      <ScrollArea viewportRef={viewport} h={props.h ?? 372} scrollbars='y' style={{ position: 'relative' }}>
        {props.isLoading ? (
          <Loader
            type='bars'
            style={{
              position: 'absolute',
              top: '35%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
            }}
          />
        ) : (
          <SelectionOptionsRoot
            options={props.options.slice((activePage - 1) * NUM_PER_PAGE, activePage * NUM_PER_PAGE)}
            type={props.type}
            skillAdjustment={props.skillAdjustment}
            abilityBlockType={props.abilityBlockType}
            onClick={props.onClick ? props.onClick : () => {}}
            selectedId={props.selectedId}
            selectedOptionUUID={props.selectedOptionUUID}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            creaturePreviewZIndex={props.creaturePreviewZIndex}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        )}
      </ScrollArea>
      {props.footerSummary ? (
        <Group justify='space-between' align='center' wrap='wrap' gap='xs' pt={4}>
          <Text fz='xs' c='dimmed' style={{ fontVariantNumeric: 'tabular-nums' }}>
            {props.footerSummary}
          </Text>
          <Pagination
            size='sm'
            total={Math.ceil(props.options.length / NUM_PER_PAGE)}
            value={activePage}
            onChange={(value) => {
              setPage(value);
              scrollToTop();
            }}
          />
        </Group>
      ) : (
        <Center>
          <Pagination
            size='sm'
            total={Math.ceil(props.options.length / NUM_PER_PAGE)}
            value={activePage}
            onChange={(value) => {
              setPage(value);
              scrollToTop();
            }}
          />
        </Center>
      )}
    </>
  );
}

function SelectionOptionsRoot(props: {
  options: Record<string, any>[];
  type: SelectContentType;
  skillAdjustment?: ExtendedProficiencyType;
  abilityBlockType?: AbilityBlockType;
  onClick: (option: Record<string, any>) => void;
  selectedId?: number;
  selectedOptionUUID?: string;
  includeOptions?: boolean;
  showButton?: boolean;
  creaturePreviewZIndex?: number;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  // Render appropriate options based on type
  if (props.type === 'ability-block') {
    if (props.abilityBlockType === 'feat') {
      return (
        <>
          {props.options.map((feat, index) => (
            <FeatSelectionOption
              key={'feat-' + index}
              feat={feat as AbilityBlock}
              onClick={props.onClick}
              selected={props.selectedId === feat.id}
              displayLevel={true}
              showButton={props.showButton}
              includeOptions={props.includeOptions}
              onDelete={props.onDelete}
              onCopy={props.onCopy}
            />
          ))}
        </>
      );
    } else if (props.abilityBlockType === 'action') {
      return (
        <>
          {props.options.map((action, index) => (
            <ActionSelectionOption
              key={'action-' + index}
              action={action as AbilityBlock}
              onClick={props.onClick}
              selected={props.selectedId === action.id}
              showButton={props.showButton}
              includeOptions={props.includeOptions}
              onDelete={props.onDelete}
              onCopy={props.onCopy}
            />
          ))}
        </>
      );
    } else if (props.abilityBlockType === 'class-feature') {
      return (
        <>
          {props.options.map((classFeature, index) => (
            <ClassFeatureSelectionOption
              key={'class-feature-' + index}
              classFeature={classFeature as AbilityBlock}
              onClick={props.onClick}
              selected={props.selectedId === classFeature.id}
              showButton={props.showButton}
              includeOptions={props.includeOptions}
              onDelete={props.onDelete}
              onCopy={props.onCopy}
            />
          ))}
        </>
      );
    } else if (props.abilityBlockType === 'sense') {
      return (
        <>
          {props.options.map((sense, index) => (
            <SenseSelectionOption
              key={'sense-' + index}
              sense={sense as AbilityBlock}
              onClick={props.onClick}
              selected={props.selectedId === sense.id}
              showButton={props.showButton}
              includeOptions={props.includeOptions}
              onDelete={props.onDelete}
              onCopy={props.onCopy}
            />
          ))}
        </>
      );
    } else if (props.abilityBlockType === 'physical-feature') {
      return (
        <>
          {props.options.map((physicalFeature, index) => (
            <PhysicalFeatureSelectionOption
              key={'physical-feature-' + index}
              physicalFeature={physicalFeature as AbilityBlock}
              onClick={props.onClick}
              selected={props.selectedId === physicalFeature.id}
              showButton={props.showButton}
              includeOptions={props.includeOptions}
              onDelete={props.onDelete}
              onCopy={props.onCopy}
            />
          ))}
        </>
      );
    } else if (props.abilityBlockType === 'mode') {
      return (
        <>
          {props.options.map((mode, index) => (
            <ModeSelectionOption
              key={'mode-' + index}
              mode={mode as AbilityBlock}
              onClick={props.onClick}
              selected={props.selectedId === mode.id}
              showButton={props.showButton}
              includeOptions={props.includeOptions}
              onDelete={props.onDelete}
              onCopy={props.onCopy}
            />
          ))}
        </>
      );
    } else if (props.abilityBlockType === 'heritage') {
      return (
        <>
          {props.options.map((heritage, index) => (
            <HeritageSelectionOption
              key={'heritage-' + index}
              heritage={heritage as AbilityBlock}
              onClick={props.onClick}
              selected={props.selectedId === heritage.id}
              showButton={props.showButton}
              includeOptions={props.includeOptions}
              onDelete={props.onDelete}
              onCopy={props.onCopy}
            />
          ))}
        </>
      );
    }
  }
  if (props.type === 'class') {
    return (
      <>
        {props.options.map((class_, index) => (
          <ClassSelectionOption
            key={'class-' + index}
            class_={class_ as Class}
            onClick={props.onClick}
            selected={props.selectedId === class_.id}
            hasSelected={props.selectedId !== undefined}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'background') {
    return (
      <>
        {props.options.map((background, index) => (
          <BackgroundSelectionOption
            key={'background-' + index}
            background={background as Background}
            onClick={props.onClick}
            selected={props.selectedId === background.id}
            hasSelected={props.selectedId !== undefined}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'ancestry') {
    return (
      <>
        {props.options.map((ancestry, index) => (
          <AncestrySelectionOption
            key={'ancestry-' + index}
            ancestry={ancestry as Ancestry}
            onClick={props.onClick}
            selected={props.selectedId === ancestry.id}
            hasSelected={props.selectedId !== undefined}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'archetype') {
    return (
      <>
        {props.options.map((archetype, index) => (
          <ArchetypeSelectionOption
            key={'archetype-' + index}
            archetype={archetype as Archetype}
            onClick={props.onClick}
            selected={props.selectedId === archetype.id}
            hasSelected={props.selectedId !== undefined}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'versatile-heritage') {
    return (
      <>
        {props.options.map((versatileHeritage, index) => (
          <VersatileHeritageSelectionOption
            key={'versatile-heritage-' + index}
            versatileHeritage={versatileHeritage as VersatileHeritage}
            onClick={props.onClick}
            selected={props.selectedId === versatileHeritage.id}
            hasSelected={props.selectedId !== undefined}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'item') {
    return (
      <>
        {props.options.map((item, index) => (
          <ItemSelectionOption
            key={'item-' + index}
            item={item as Item}
            onClick={props.onClick}
            selected={props.selectedId === item.id}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'spell') {
    return (
      <>
        {props.options.map((spell, index) => (
          <SpellSelectionOption
            key={'spell-' + index}
            spell={spell as Spell}
            onClick={props.onClick}
            selected={
              props.selectedOptionUUID === undefined
                ? props.selectedId === spell.id
                : props.selectedOptionUUID === spell._select_uuid
            }
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'trait') {
    return (
      <>
        {props.options.map((trait, index) => (
          <TraitSelectionOption
            key={'trait-' + index}
            trait={trait as Trait}
            onClick={props.onClick}
            selected={props.selectedId === trait.id}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'class-archetype') {
    return (
      <>
        {props.options.map((classArchetype, index) => (
          <ClassArchetypeSelectionOption
            key={'class-archetype-' + index}
            classArchetype={classArchetype as ClassArchetype}
            onClick={props.onClick}
            selected={props.selectedId === classArchetype.id}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'language') {
    return (
      <>
        {props.options.map((language, index) => (
          <LanguageSelectionOption
            key={'language-' + index}
            language={language as Language}
            onClick={props.onClick}
            selected={props.selectedId === language.id}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'creature') {
    return (
      <>
        {props.options.map((creature, index) => (
          <CreatureSelectionOption
            key={'creature-' + index}
            creature={creature as Creature}
            onClick={props.onClick}
            selected={props.selectedId === creature.id}
            showButton={props.showButton}
            includeOptions={props.includeOptions}
            previewZIndex={props.creaturePreviewZIndex}
            onDelete={props.onDelete}
            onCopy={props.onCopy}
          />
        ))}
      </>
    );
  }
  if (props.type === 'hazard') {
    return (
      <>
        {props.options.map((hazard) => (
          <HazardSelectionOption
            key={'hazard-' + hazard.id}
            hazard={hazard as Hazard}
            onClick={props.onClick}
            selected={props.selectedId === hazard.id}
            showButton={props.showButton}
            previewZIndex={props.creaturePreviewZIndex}
          />
        ))}
      </>
    );
  }

  // Skill increase with lore support
  const isSkillIncreaseWithLore = props.skillAdjustment && props.options.find((o) => o.variable === 'SKILL_LORE____');
  if (isSkillIncreaseWithLore) {
    const addNewLore = (option: AbilityBlock) => {
      openContextModal({
        modal: 'addNewLore',
        title: (
          <Title order={3} component='span' style={{ display: 'block' }}>
            Add New Lore
          </Title>
        ),
        innerProps: {
          onConfirm: (loreName: string) => {
            props.onClick({
              ...option,
              _select_uuid: `SKILL_LORE_${loreName}`,
            });
          },
        },
      });
    };

    // If the only options are lores, it's adding a new lore. Just shortcut to that.
    if (props.options.filter((o) => o.variable.startsWith('SKILL_LORE_')).length === props.options.length) {
      modals.closeAll();
      addNewLore(isSkillIncreaseWithLore as AbilityBlock);
      return null;
    }

    return (
      <>
        {props.options
          .filter((o) => o.variable !== 'SKILL_LORE____')
          .map((option, index) => (
            <GenericSelectionOption
              key={'generic-' + index}
              option={option as GenericAbilityBlock}
              onClick={props.onClick}
              selected={props.selectedId === option.id}
              skillAdjustment={props.skillAdjustment}
              showButton={props.showButton}
              includeOptions={props.includeOptions}
              onDelete={props.onDelete}
              onCopy={props.onCopy}
            />
          ))}
        <GenericSelectionOption
          option={
            {
              ...isSkillIncreaseWithLore,
              name: `Add New Lore`,
            } as GenericAbilityBlock
          }
          onClick={(option) => {
            addNewLore(option);
          }}
          selected={false}
          skillAdjustment={props.skillAdjustment}
          showButton={props.showButton}
          includeOptions={props.includeOptions}
          onDelete={props.onDelete}
          onCopy={props.onCopy}
        />
      </>
    );
  }

  // Generic ability block. Probably used for variables.
  return (
    <>
      {props.options.map((option, index) => (
        <GenericSelectionOption
          key={'generic-' + index}
          option={option as GenericAbilityBlock}
          onClick={props.onClick}
          selected={props.selectedId === option.id}
          skillAdjustment={props.skillAdjustment}
          showButton={props.showButton}
          includeOptions={props.includeOptions}
          onDelete={props.onDelete}
          onCopy={props.onCopy}
        />
      ))}
    </>
  );
}

interface GenericAbilityBlock extends AbilityBlock {
  _content_type?: ContentType;
  _select_uuid?: string;
  _custom_select?: GenericData;
  _is_core?: boolean;
  _source_level?: number;
  _skill_preview?: unknown;
}
export function GenericSelectionOption(props: {
  option: GenericAbilityBlock;
  onClick: (option: GenericAbilityBlock) => void;
  selected?: boolean;
  skillAdjustment?: ExtendedProficiencyType;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [_drawer, openDrawer] = useAtom(drawerState);

  if (props.option._content_type === 'language') {
    // Route to language option
    return (
      <LanguageSelectionOption
        language={props.option as unknown as Language}
        onClick={() => props.onClick(props.option)}
        selected={props.selected}
        includeOptions={props.includeOptions}
        onDelete={props.onDelete}
        onCopy={props.onCopy}
      />
    );
  }

  // It's a custom selection option
  if (props.option._custom_select) {
    return (
      <BaseSelectionOption
        leftSection={
          <Group wrap='nowrap' gap={5}>
            <Box pl={8}>
              <Text fz='sm'>{props.option._custom_select.title}</Text>
            </Box>
          </Group>
        }
        showButton={props.showButton}
        selected={props.selected}
        onClick={() => {
          openDrawer({
            type: 'generic',
            data: {
              ...props.option._custom_select,
              onSelect:
                props.showButton || props.showButton === undefined ? () => props.onClick(props.option) : undefined,
            },
            extra: { addToHistory: true },
          });
          props.onClick(props.option);
        }}
        onButtonClick={() => {
          props.onClick(props.option);
        }}
        includeOptions={props.includeOptions}
        onOptionsDelete={() => props.onDelete?.(props.option.id)}
        onOptionsCopy={() => props.onCopy?.(props.option.id)}
      />
    );
  }

  // @ts-ignore
  const variable = getVariable('CHARACTER', props.option.variable);

  // It's some kind of variable selection option that's not a prof or a prof but without an attribute
  if (variable?.type !== 'prof' || !variable.value.attribute) {
    return (
      <BaseSelectionOption
        leftSection={
          <Group wrap='nowrap' gap={8} pl={8}>
            <Text fz='sm'>{props.option.name}</Text>
          </Group>
        }
        showButton={props.showButton}
        selected={props.selected}
        onClick={() => {
          props.onClick(props.option);
        }}
        onHover={setHovered}
        includeOptions={props.includeOptions}
        onOptionsDelete={() => props.onDelete?.(props.option.id)}
        onOptionsCopy={() => props.onCopy?.(props.option.id)}
      />
    );
  }

  ////////////////////////////
  // It's a prof selection: //
  ////////////////////////////

  let currentProf: ProficiencyType | undefined | null = compileProficiencyType((variable as VariableProf)?.value);
  let nextProf =
    props.skillAdjustment === '1'
      ? nextProficiencyType(currentProf ?? 'U')
      : props.skillAdjustment === '-1'
        ? prevProficiencyType(currentProf ?? 'U')
        : props.skillAdjustment;

  // If selected already, show the previous data to reflect the change
  if (props.selected && currentProf) {
    nextProf = currentProf;
    currentProf =
      props.skillAdjustment === '1'
        ? prevProficiencyType(currentProf)
        : props.skillAdjustment === '-1'
          ? nextProficiencyType(currentProf)
          : props.skillAdjustment;
  }

  // The engine knows the rank at this occurrence; later feats must not rewrite an earlier choice's preview.
  const calculatedPreview = SkillSelectionPreviewSchema.safeParse(props.option._skill_preview);
  if (calculatedPreview.success) {
    currentProf = calculatedPreview.data.from;
    nextProf = calculatedPreview.data.to;
  }
  const limitedByLevel = calculatedPreview.success
    ? calculatedPreview.data.limitedByLevel
    : props.skillAdjustment === '1' &&
      previewSkillAdjustment(currentProf ?? 'U', '1', props.option._source_level ?? 1).limitedByLevel;

  let alreadyProficient =
    !props.selected &&
    currentProf &&
    (currentProf === props.skillAdjustment ||
      (isProficiencyType(props.skillAdjustment) &&
        maxProficiencyType(currentProf ?? 'U', props.skillAdjustment) === currentProf));

  if (nextProf === null) {
    alreadyProficient = true;
  }
  if (calculatedPreview.success && !props.selected && calculatedPreview.data.from === calculatedPreview.data.to) {
    alreadyProficient = true;
  }

  const disabled = alreadyProficient || limitedByLevel;

  // Get bonus totals
  // @ts-ignore
  const currentTotal = getFinalProfValue('CHARACTER', props.option.variable, undefined, undefined, currentProf);
  // @ts-ignore
  const nextTotal = getFinalProfValue('CHARACTER', props.option.variable, undefined, undefined, nextProf);

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={8} pl={8}>
          {alreadyProficient ? (
            <Badge size='sm' variant='light' color='gray' circle>
              {currentProf ?? 'U'}
            </Badge>
          ) : (
            <>
              {props.selected || (hovered && !disabled) ? (
                <Badge size='sm' circle>
                  {nextProf ?? 'U'}
                </Badge>
              ) : (
                <Badge size='sm' variant='light' circle>
                  {currentProf ?? 'U'}
                </Badge>
              )}
            </>
          )}
          <Text fz='sm'>{props.option.name}</Text>
          {props.selected || (hovered && !disabled) ? (
            <Text c='gray.2' fw={600} fz='sm'>
              {nextTotal}
            </Text>
          ) : (
            <Text c='gray.6' fz='sm'>
              {currentTotal}
            </Text>
          )}
        </Group>
      }
      showButton={props.showButton}
      selected={props.selected}
      disabled={disabled}
      onClick={() => {
        props.onClick(props.option);
      }}
      onHover={setHovered}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.option.id)}
      onOptionsCopy={() => props.onCopy?.(props.option.id)}
    />
  );
}

export function BaseSelectionOption(props: {
  selected?: boolean;
  buttonTitle?: string;
  buttonProps?: ButtonProps;
  includeOptions?: boolean;
  buttonOverride?: React.ReactNode;
  showButton?: boolean;
  onClick: () => void;
  onHover?: (active: boolean) => void;
  onButtonClick?: () => void;
  onOptionsDelete?: () => void;
  onOptionsCopy?: () => void;
  leftSection?: React.ReactNode;
  rightSection?: React.ReactNode;
  level?: string | number;
  noBackground?: boolean;
  disabled?: boolean;
  disableButton?: boolean;
  px?: number;
}) {
  const theme = useMantineTheme();
  const { hovered, ref: hoverRef } = useHover();
  const { ref: sizeRef, width } = useElementSize();
  const mergedRef = useMergedRef(hoverRef, sizeRef);

  const { hovered: hoveredButton, ref: buttonRef } = useHover();

  const isPhone = isPhoneSized(width);

  useDidUpdate(() => {
    props.onHover?.(hovered);
  }, [hovered]);

  const displayButton =
    (props.showButton || props.showButton === undefined) && (props.buttonTitle || props.buttonOverride);

  return (
    <Group
      ref={mergedRef}
      py='sm'
      px={props.px ?? 'sm'}
      style={{
        cursor: 'pointer',
        borderBottom: '1px solid ' + IMPRINT_BORDER_COLOR,
        backgroundColor: (hovered || props.selected) && !props.noBackground ? 'rgba(0,0,0,0.1)' : 'transparent',
        position: 'relative',
        opacity: props.disabled ? 0.4 : 1,
        width: '100%',
        pointerEvents: props.disabled ? 'none' : undefined,
      }}
      onClick={displayButton ? props.onClick : (props.onButtonClick ?? props.onClick)}
      justify='space-between'
    >
      {props.level && parseInt(`${props.level}`) !== 0 && !isNaN(parseInt(`${props.level}`)) && (
        <Text
          fz={10}
          c='dimmed'
          ta='right'
          w={14}
          style={{
            position: 'absolute',
            top: 15,
            left: 1,
          }}
        >
          {props.level}.
        </Text>
      )}
      {props.leftSection && <Box>{props.leftSection}</Box>}
      {!isPhone && props.rightSection && (
        <Group wrap='nowrap' justify='flex-end' style={{ marginLeft: 'auto' }}>
          <Box>{props.rightSection}</Box>
          {displayButton ? <Box w={props.includeOptions ? 95 : 55}></Box> : null}
        </Group>
      )}

      {displayButton && (
        <>
          {props.buttonOverride ? (
            props.buttonOverride
          ) : (
            <>
              {props.buttonTitle && (
                <Box
                  style={{
                    position: 'absolute',
                    top: 0,
                    right: props.includeOptions ? 45 : 15,
                  }}
                >
                  <Button
                    ref={buttonRef}
                    disabled={props.disableButton}
                    size='sm'
                    variant={hoveredButton ? 'filled' : 'light'}
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onButtonClick?.();
                    }}
                    {...props.buttonProps}
                    style={{
                      height: 47, // Hardcoded for roughly how tall option is
                      borderRadius: 0,
                      ...props.buttonProps?.style,
                    }}
                  >
                    {props.buttonTitle}
                  </Button>
                </Box>
              )}
            </>
          )}
        </>
      )}

      {props.includeOptions && (
        <Menu shadow='md' width={200} zIndex={1000}>
          <Menu.Target>
            <ActionIcon
              size='sm'
              variant='subtle'
              color='gray.5'
              radius='xl'
              style={{
                position: 'absolute',
                top: 13,
                right: 15,
              }}
              aria-label='Options'
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
              }}
            >
              <IconDots size='1rem' />
            </ActionIcon>
          </Menu.Target>

          <Menu.Dropdown>
            <Menu.Label>Options</Menu.Label>
            {props.onOptionsCopy && (
              <Menu.Item
                leftSection={<IconCopy style={{ width: rem(14), height: rem(14) }} />}
                onClick={(e) => {
                  e.stopPropagation();
                  props.onOptionsCopy?.();
                }}
              >
                Duplicate
              </Menu.Item>
            )}

            {props.onOptionsDelete && (
              <Menu.Item
                color='red'
                leftSection={<IconTrash style={{ width: rem(14), height: rem(14) }} />}
                onClick={(e) => {
                  e.stopPropagation();
                  props.onOptionsDelete?.();
                }}
              >
                Delete
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
      )}
    </Group>
  );
}

export function FeatSelectionOption(props: {
  feat: AbilityBlock;
  onClick: (feat: AbilityBlock) => void;
  selected?: boolean;
  displayLevel?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);
  const character = useAtomValue(characterState);
  const DETECT_PREREQUS = character?.options?.auto_detect_prerequisites ?? false;

  const prereqMet = DETECT_PREREQUS && meetsPrerequisites('CHARACTER', props.feat.prerequisites ?? undefined);

  // Hide deprecated options
  if (props.feat.meta_data?.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5} pl={8}>
          <Box>
            <Text fz='sm'>{props.feat.name}</Text>
          </Box>
          <Box>
            <ActionSymbol cost={props.feat.actions} gap={5} />
          </Box>
          {prereqMet && prereqMet.result && (
            <>
              {prereqMet.result === 'FULLY' && (
                <ThemeIcon variant='light' size='xs' radius='xl'>
                  <IconCheck style={{ width: '70%', height: '70%' }} />
                </ThemeIcon>
              )}
              {prereqMet.result === 'PARTIALLY' && (
                <ThemeIcon variant='light' size='xs' radius='xl'>
                  <IconZoomCheck style={{ width: '70%', height: '70%' }} />
                </ThemeIcon>
              )}
              {prereqMet.result === 'UNKNOWN' && (
                <ThemeIcon variant='light' size='xs' radius='xl' color='yellow'>
                  <IconZoomQuestion style={{ width: '70%', height: '70%' }} />
                </ThemeIcon>
              )}
              {prereqMet.result === 'NOT' && (
                <ThemeIcon variant='light' size='xs' radius='xl' color='red'>
                  <IconX style={{ width: '70%', height: '70%' }} />
                </ThemeIcon>
              )}
            </>
          )}
        </Group>
      }
      rightSection={
        <TraitsDisplay
          justify='flex-end'
          size='xs'
          traitIds={props.feat.traits ?? []}
          rarity={props.feat.rarity}
          availability={props.feat.availability ?? undefined}
        />
      }
      showButton={props.showButton}
      level={
        props.displayLevel && props.feat.meta_data?.unselectable !== true ? (props.feat.level ?? undefined) : undefined
      }
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'feat',
          data: {
            id: props.feat.id,
            onSelect: props.showButton || props.showButton === undefined ? () => props.onClick(props.feat) : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.feat)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.feat.id)}
      onOptionsCopy={() => props.onCopy?.(props.feat.id)}
    />
  );
}

export function ActionSelectionOption(props: {
  action: AbilityBlock;
  onClick: (action: AbilityBlock) => void;
  selected?: boolean;
  includeOptions?: boolean;
  showButton?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.action.meta_data?.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5}>
          <Box pl={8}>
            <Text fz='sm'>{props.action.name}</Text>
          </Box>
          <Box>
            <ActionSymbol cost={props.action.actions} gap={5} />
          </Box>
        </Group>
      }
      rightSection={
        <TraitsDisplay
          justify='flex-end'
          size='xs'
          traitIds={props.action.traits ?? []}
          rarity={props.action.rarity}
          availability={props.action.availability ?? undefined}
          skill={props.action.meta_data?.skill}
        />
      }
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'action',
          data: {
            id: props.action.id,
            onSelect:
              props.showButton || props.showButton === undefined ? () => props.onClick(props.action) : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.action)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.action.id)}
      onOptionsCopy={() => props.onCopy?.(props.action.id)}
    />
  );
}

export function ClassFeatureSelectionOption(props: {
  classFeature: AbilityBlock;
  onClick: (classFeature: AbilityBlock) => void;
  selected?: boolean;
  includeOptions?: boolean;
  showButton?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);
  const character = useAtomValue(characterState);

  // Find first selected option
  let selectedOption: OperationSelectOptionCustom | null = null;
  for (const op of props.classFeature.operations ?? []) {
    const option = getSelectedCustomOption(character, op);
    if (option) {
      selectedOption = option;
      break;
    }
  }

  // Hide deprecated options
  if (props.classFeature.meta_data?.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5}>
          <Box pl={8}>
            <Text fz='sm'>
              {props.classFeature.name}
              {selectedOption ? ` — ${selectedOption.title}` : ''}
            </Text>
          </Box>
          <Box>
            <ActionSymbol cost={props.classFeature.actions} gap={5} />
          </Box>
        </Group>
      }
      rightSection={
        <TraitsDisplay
          justify='flex-end'
          size='xs'
          traitIds={props.classFeature.traits ?? []}
          rarity={props.classFeature.rarity}
          availability={props.classFeature.availability ?? undefined}
          skill={props.classFeature.meta_data?.skill}
        />
      }
      level={props.classFeature.level ?? undefined}
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'class-feature',
          data: {
            id: props.classFeature.id,
            onSelect:
              props.showButton || props.showButton === undefined ? () => props.onClick(props.classFeature) : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.classFeature)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.classFeature.id)}
      onOptionsCopy={() => props.onCopy?.(props.classFeature.id)}
    />
  );
}

export function HeritageSelectionOption(props: {
  heritage: AbilityBlock;
  onClick: (heritage: AbilityBlock) => void;
  selected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.heritage.meta_data?.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5}>
          <Box pl={8}>
            <Text fz='sm'>{props.heritage.name}</Text>
          </Box>
          <Box>
            <ActionSymbol cost={props.heritage.actions} gap={5} />
          </Box>
        </Group>
      }
      rightSection={
        <TraitsDisplay
          justify='flex-end'
          size='xs'
          traitIds={props.heritage.traits ?? []}
          rarity={props.heritage.rarity}
          availability={props.heritage.availability ?? undefined}
          skill={props.heritage.meta_data?.skill}
        />
      }
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'heritage',
          data: {
            id: props.heritage.id,
            onSelect:
              props.showButton || props.showButton === undefined ? () => props.onClick(props.heritage) : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.heritage)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.heritage.id)}
      onOptionsCopy={() => props.onCopy?.(props.heritage.id)}
    />
  );
}

export function PhysicalFeatureSelectionOption(props: {
  physicalFeature: AbilityBlock;
  onClick: (physicalFeature: AbilityBlock) => void;
  selected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.physicalFeature.meta_data?.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5}>
          <Box pl={8}>
            <Text fz='sm'>{props.physicalFeature.name}</Text>
          </Box>
          <Box>
            <ActionSymbol cost={props.physicalFeature.actions} gap={5} />
          </Box>
        </Group>
      }
      rightSection={
        <TraitsDisplay
          justify='flex-end'
          size='xs'
          traitIds={props.physicalFeature.traits ?? []}
          rarity={props.physicalFeature.rarity}
          availability={props.physicalFeature.availability ?? undefined}
          skill={props.physicalFeature.meta_data?.skill}
        />
      }
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'physical-feature',
          data: {
            id: props.physicalFeature.id,
            onSelect:
              props.showButton || props.showButton === undefined
                ? () => props.onClick(props.physicalFeature)
                : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.physicalFeature)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.physicalFeature.id)}
      onOptionsCopy={() => props.onCopy?.(props.physicalFeature.id)}
    />
  );
}

export function ModeSelectionOption(props: {
  mode: AbilityBlock;
  onClick: (mode: AbilityBlock) => void;
  selected?: boolean;
  showButton?: boolean;
  buttonTitle?: string;
  buttonProps?: ButtonProps;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.mode.meta_data?.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5}>
          <Box pl={8}>
            <Text fz='sm'>{props.mode.name}</Text>
          </Box>
        </Group>
      }
      rightSection={
        <TraitsDisplay
          justify='flex-end'
          size='xs'
          traitIds={props.mode.traits ?? []}
          rarity={props.mode.rarity}
          availability={props.mode.availability ?? undefined}
          skill={props.mode.meta_data?.skill}
        />
      }
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'mode',
          data: {
            id: props.mode.id,
            onSelect: props.showButton || props.showButton === undefined ? () => props.onClick(props.mode) : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle={props.buttonTitle ?? 'Select'}
      buttonProps={props.buttonProps}
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.mode)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.mode.id)}
      onOptionsCopy={() => props.onCopy?.(props.mode.id)}
    />
  );
}

export function SenseSelectionOption(props: {
  sense: AbilityBlock;
  onClick: (sense: AbilityBlock) => void;
  selected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.sense.meta_data?.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5}>
          <Box pl={8}>
            <Text fz='sm'>{props.sense.name}</Text>
          </Box>
          <Box>
            <ActionSymbol cost={props.sense.actions} gap={5} />
          </Box>
        </Group>
      }
      rightSection={
        <TraitsDisplay
          justify='flex-end'
          size='xs'
          traitIds={props.sense.traits ?? []}
          rarity={props.sense.rarity}
          availability={props.sense.availability ?? undefined}
          skill={props.sense.meta_data?.skill}
        />
      }
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'sense',
          data: {
            id: props.sense.id,
            onSelect: props.showButton || props.showButton === undefined ? () => props.onClick(props.sense) : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.sense)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.sense.id)}
      onOptionsCopy={() => props.onCopy?.(props.sense.id)}
    />
  );
}

export function ClassSelectionOption(props: {
  class_: Class;
  onClick: (class_: Class) => void;
  selected?: boolean;
  hasSelected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  const classHp = getStatDisplay('CHARACTER', 'MAX_HEALTH_CLASS_PER_LEVEL', props.class_.operations ?? [], 'READ');
  const attributes = getStatBlockDisplay(
    'CHARACTER',
    getAllAttributeVariables('CHARACTER').map((v) => v.name),
    props.class_.operations ?? [],
    'READ'
  );
  const keyAttribute =
    attributes.length > 0
      ? attributes[0]
      : {
          ui: null,
          operation: null,
        };

  const openConfirmModal = () =>
    modals.openConfirmModal({
      id: 'change-option',
      title: (
        <Title order={4} component='span' style={{ display: 'block' }}>
          Change Class
        </Title>
      ),
      children: (
        <Text size='sm'>Are you sure you want to change your class? Any previous class selections will be erased.</Text>
      ),
      labels: { confirm: 'Confirm', cancel: 'Cancel' },
      onCancel: () => {},
      onConfirm: () => props.onClick(props.class_),
    });

  const onSelect = () => {
    if (props.hasSelected && !props.selected) {
      openConfirmModal();
    } else {
      props.onClick(props.class_);
    }
  };

  // Hide deprecated options
  if (props.class_.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap'>
          <Avatar
            src={props.class_.artwork_url}
            radius='sm'
            styles={{
              image: {
                objectFit: 'contain',
              },
            }}
          />

          <div style={{ flex: 1 }}>
            <Text size='sm' fw={500}>
              {props.class_.name}
            </Text>

            <Group gap={5}>
              <Badge
                variant='dot'
                size='xs'
                styles={{
                  root: {
                    // @ts-ignore
                    '--badge-dot-size': 0,
                  },
                }}
                c='gray.6'
              >
                {classHp.ui ?? '-'} HP
              </Badge>
              <Badge
                variant='dot'
                size='xs'
                styles={{
                  root: {
                    // @ts-ignore
                    '--badge-dot-size': 0,
                  },
                }}
                c='gray.6'
              >
                {keyAttribute.ui ?? 'Varies'}
              </Badge>
            </Group>
          </div>
        </Group>
      }
      rightSection={<TraitsDisplay justify='flex-end' size='xs' traitIds={[]} rarity={props.class_.rarity} />}
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'class',
          data: {
            id: props.class_.id,
            onSelect: props.showButton || props.showButton === undefined ? () => onSelect() : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      buttonProps={{
        style: {
          height: 63,
        },
      }}
      disableButton={props.selected}
      onButtonClick={() => onSelect()}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.class_.id)}
      onOptionsCopy={() => props.onCopy?.(props.class_.id)}
    />
  );
}

export function AncestrySelectionOption(props: {
  ancestry: Ancestry;
  onClick: (ancestry: Ancestry) => void;
  selected?: boolean;
  hasSelected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);
  const character = useAtomValue(characterState);

  const operations = character
    ? getAdjustedAncestryOperations('CHARACTER', character, props.ancestry.operations ?? [])
    : (props.ancestry.operations ?? []);

  const ancestryHp = getStatDisplay('CHARACTER', 'MAX_HEALTH_ANCESTRY', operations, 'READ');
  const attributes = getStatBlockDisplay(
    'CHARACTER',
    getAllAttributeVariables('CHARACTER').map((v) => v.name),
    operations,
    'READ'
  );

  const flawAttributes = getStatBlockDisplay(
    'CHARACTER',
    getAllAttributeVariables('CHARACTER').map((v) => v.name),
    operations,
    'READ',
    undefined,
    { onlyNegatives: true }
  );

  const openConfirmModal = () =>
    modals.openConfirmModal({
      id: 'change-option',
      title: (
        <Title order={4} component='span' style={{ display: 'block' }}>
          Change Ancestry
        </Title>
      ),
      children: (
        <Text size='sm'>
          Are you sure you want to change your ancestry? Any previous ancestry selections will be erased.
        </Text>
      ),
      labels: { confirm: 'Confirm', cancel: 'Cancel' },
      onCancel: () => {},
      onConfirm: () => props.onClick(props.ancestry),
    });

  const onSelect = () => {
    if (props.hasSelected && !props.selected) {
      openConfirmModal();
    } else {
      props.onClick(props.ancestry);
    }
  };

  // Hide deprecated options
  if (props.ancestry.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap'>
          <Avatar
            src={props.ancestry.artwork_url}
            radius='sm'
            styles={{
              image: {
                objectFit: 'contain',
              },
            }}
          />

          <div style={{ flex: 1 }}>
            <Text size='sm' fw={500}>
              {props.ancestry.name}
            </Text>

            <Group gap={5}>
              <Badge
                variant='dot'
                size='xs'
                styles={{
                  root: {
                    // @ts-ignore
                    '--badge-dot-size': 0,
                  },
                }}
                c='gray.6'
              >
                {ancestryHp.ui} HP
              </Badge>
              <Badge
                variant='dot'
                size='xs'
                styles={{
                  root: {
                    // @ts-ignore
                    '--badge-dot-size': 0,
                  },
                }}
                c='gray.6'
              >
                +
                {attributes.flatMap((attribute, index) =>
                  index < attributes.length - 1 ? [attribute.ui, ', '] : [attribute.ui]
                )}
              </Badge>
              {flawAttributes.length > 0 && (
                <Badge
                  variant='dot'
                  size='xs'
                  styles={{
                    root: {
                      // @ts-ignore
                      '--badge-dot-size': 0,
                    },
                  }}
                  c='gray.6'
                >
                  -
                  {flawAttributes.flatMap((attribute, index) =>
                    index < flawAttributes.length - 1 ? [attribute.ui, ', '] : [attribute.ui]
                  )}
                </Badge>
              )}
            </Group>
          </div>
        </Group>
      }
      rightSection={<TraitsDisplay justify='flex-end' size='xs' traitIds={[]} rarity={props.ancestry.rarity} />}
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'ancestry',
          data: {
            id: props.ancestry.id,
            onSelect: props.showButton || props.showButton === undefined ? () => onSelect() : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      buttonProps={{
        style: {
          height: 63,
        },
      }}
      disableButton={props.selected}
      onButtonClick={() => onSelect()}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.ancestry.id)}
      onOptionsCopy={() => props.onCopy?.(props.ancestry.id)}
    />
  );
}

export function BackgroundSelectionOption(props: {
  background: Background;
  onClick: (background: Background) => void;
  selected?: boolean;
  hasSelected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  const openConfirmModal = () =>
    modals.openConfirmModal({
      id: 'change-option',
      title: (
        <Title order={4} component='span' style={{ display: 'block' }}>
          Change Background
        </Title>
      ),
      children: (
        <Text size='sm'>
          Are you sure you want to change your background? Any previous background selections will be erased.
        </Text>
      ),
      labels: { confirm: 'Confirm', cancel: 'Cancel' },
      onCancel: () => {},
      onConfirm: () => props.onClick(props.background),
    });

  const attributes = getStatBlockDisplay(
    'CHARACTER',
    getAllAttributeVariables('CHARACTER').map((v) => v.name),
    props.background.operations ?? [],
    'READ'
  );

  const onSelect = () => {
    if (props.hasSelected && !props.selected) {
      openConfirmModal();
    } else {
      props.onClick(props.background);
    }
  };

  // Hide deprecated options
  if (props.background.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap'>
          <div style={{ flex: 1 }}>
            <Text size='sm' fw={500}>
              {props.background.name}
            </Text>

            <Group gap={5}>
              {attributes.map((attribute, index) => (
                <Badge
                  key={index}
                  variant='dot'
                  size='xs'
                  styles={{
                    root: {
                      // @ts-ignore
                      '--badge-dot-size': 0,
                    },
                  }}
                  c='gray.6'
                >
                  {attribute.ui}
                </Badge>
              ))}
            </Group>
          </div>
        </Group>
      }
      rightSection={<TraitsDisplay justify='flex-end' size='xs' traitIds={[]} rarity={props.background.rarity} />}
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'background',
          data: {
            id: props.background.id,
            onSelect: props.showButton || props.showButton === undefined ? () => onSelect() : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      buttonProps={{
        style: {
          height: 63,
        },
      }}
      disableButton={props.selected}
      onButtonClick={() => onSelect()}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.background.id)}
      onOptionsCopy={() => props.onCopy?.(props.background.id)}
    />
  );
}

export function ArchetypeSelectionOption(props: {
  archetype: Archetype;
  onClick: (archetype: Archetype) => void;
  selected?: boolean;
  hasSelected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.archetype.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap'>
          <Avatar
            src={props.archetype.artwork_url}
            radius='sm'
            styles={{
              image: {
                objectFit: 'contain',
              },
            }}
          />

          <div style={{ flex: 1 }}>
            <Text size='sm' fw={500}>
              {props.archetype.name}
            </Text>
          </div>
        </Group>
      }
      rightSection={<TraitsDisplay justify='flex-end' size='xs' traitIds={[]} rarity={props.archetype.rarity} />}
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'archetype',
          data: {
            id: props.archetype.id,
            onSelect:
              props.showButton || props.showButton === undefined ? () => props.onClick(props.archetype) : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.archetype)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.archetype.id)}
      onOptionsCopy={() => props.onCopy?.(props.archetype.id)}
    />
  );
}

export function VersatileHeritageSelectionOption(props: {
  versatileHeritage: VersatileHeritage;
  onClick: (versatileHeritage: VersatileHeritage) => void;
  selected?: boolean;
  hasSelected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.versatileHeritage.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap'>
          <Avatar
            src={props.versatileHeritage.artwork_url}
            radius='sm'
            styles={{
              image: {
                objectFit: 'contain',
              },
            }}
          />

          <div style={{ flex: 1 }}>
            <Text size='sm' fw={500}>
              {props.versatileHeritage.name}
            </Text>
          </div>
        </Group>
      }
      rightSection={
        <TraitsDisplay justify='flex-end' size='xs' traitIds={[]} rarity={props.versatileHeritage.rarity} />
      }
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'versatile-heritage',
          data: {
            id: props.versatileHeritage.id,
            onSelect:
              props.showButton || props.showButton === undefined
                ? () => props.onClick(props.versatileHeritage)
                : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.versatileHeritage)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.versatileHeritage.id)}
      onOptionsCopy={() => props.onCopy?.(props.versatileHeritage.id)}
    />
  );
}

export function ItemSelectionOption(props: {
  item: Item;
  onClick?: (item: Item) => void;
  selected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
  includeAdd?: boolean;
  onAdd?: (item: Item, type: 'GIVE' | 'BUY' | 'FORMULA') => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.item.meta_data?.deprecated && !props.selected) return null;

  const armorGradeView = getArmorGradeView(props.item);

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' pl={8}>
          <Box>
            <Text fz='sm'>{props.item.name}</Text>
          </Box>
        </Group>
      }
      rightSection={
        <TraitsDisplay
          justify='flex-end'
          size='xs'
          traitIds={armorGradeView.kind === 'final' ? compileTraits(props.item) : (props.item.traits ?? [])}
          rarity={props.item.rarity}
          availability={props.item.availability ?? undefined}
          pfSize={props.item.size}
          archaic={isItemArchaic(props.item)}
        />
      }
      showButton={props.showButton}
      selected={props.selected}
      onClick={
        props.onClick
          ? () =>
              openDrawer({
                type: 'item',
                data: {
                  id: props.item.id,
                  onSelect:
                    props.showButton || props.showButton === undefined ? () => props.onClick?.(props.item) : undefined,
                },
                extra: { addToHistory: true },
              })
          : () => {}
      }
      level={getEffectiveItemLevel(props.item)}
      buttonOverride={
        props.includeAdd ? (
          <Box
            style={{
              position: 'absolute',
              top: 13,
              right: 15,
            }}
          >
            <BuyItemButton
              onBuy={() => props.onAdd?.(props.item, 'BUY')}
              onGive={() => props.onAdd?.(props.item, 'GIVE')}
              onFormula={() => props.onAdd?.(props.item, 'FORMULA')}
            />
          </Box>
        ) : undefined
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={props.onClick ? () => props.onClick?.(props.item) : undefined}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.item.id)}
      onOptionsCopy={() => props.onCopy?.(props.item.id)}
    />
  );
}

export function SpellSelectionOption(props: {
  spell: Spell;
  onClick?: (spell: Spell) => void;
  selected?: boolean;
  includeOptions?: boolean;
  showButton?: boolean;
  hideTraits?: boolean;
  leftSection?: React.ReactNode;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
  noBackground?: boolean;
  hideRank?: boolean;
  exhausted?: boolean;
  px?: number;
  prefix?: React.ReactNode;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.spell.meta_data?.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5}>
          <Box pl={8}>
            <Text fz='sm' td={props.exhausted ? 'line-through' : undefined}>
              {props.prefix}
              {props.spell.name}
            </Text>
          </Box>
          {isActionCost(props.spell.cast) && (
            <Box>
              <ActionSymbol cost={props.spell.cast} gap={5} />
            </Box>
          )}
          {props.leftSection && <Box>{props.leftSection}</Box>}
        </Group>
      }
      rightSection={
        props.hideTraits ? null : (
          <TraitsDisplay
            justify='flex-end'
            size='xs'
            traitIds={props.spell.traits ?? []}
            rarity={props.spell.rarity}
            availability={props.spell.availability ?? undefined}
          />
        )
      }
      showButton={props.showButton}
      selected={props.selected}
      level={!props.hideRank && props.spell.rank !== 0 ? props.spell.rank : undefined}
      disabled={props.exhausted}
      noBackground={props.noBackground}
      onClick={
        props.onClick
          ? () =>
              openDrawer({
                type: 'spell',
                data: {
                  id: props.spell.id,
                  onSelect:
                    props.showButton || props.showButton === undefined ? () => props.onClick?.(props.spell) : undefined,
                },
                extra: { addToHistory: true },
              })
          : () => {}
      }
      buttonTitle='Select'
      px={props.px}
      disableButton={props.selected}
      onButtonClick={props.onClick ? () => props.onClick?.(props.spell) : undefined}
      includeOptions={props.includeOptions}
      onOptionsDelete={props.onDelete ? () => props.onDelete?.(props.spell.id) : undefined}
      onOptionsCopy={props.onCopy ? () => props.onCopy?.(props.spell.id) : undefined}
    />
  );
}

export function TraitSelectionOption(props: {
  trait: Trait;
  onClick: (trait: Trait) => void;
  selected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const theme = useMantineTheme();
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.trait.meta_data?.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5}>
          <Indicator
            disabled={!props.trait.meta_data?.important}
            inline
            size={12}
            offset={-10}
            position='middle-end'
            color={theme.colors.gray[5]}
            withBorder
          >
            <Box pl={8}>
              <Text fz='sm'>{props.trait.name}</Text>
            </Box>
          </Indicator>
        </Group>
      }
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'trait',
          data: {
            id: props.trait.id,
            onSelect: props.showButton || props.showButton === undefined ? () => props.onClick(props.trait) : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.trait)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.trait.id)}
      onOptionsCopy={() => props.onCopy?.(props.trait.id)}
    />
  );
}

export function LanguageSelectionOption(props: {
  language: Language;
  onClick: (language: Language) => void;
  selected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.language.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5}>
          <Box pl={8}>
            <Text fz='sm'>{props.language.name}</Text>
          </Box>
          {/* @ts-ignore */}
          {props.language._is_core && (
            <ThemeIcon variant='light' size='xs' radius='xl'>
              <IconCheck style={{ width: '70%', height: '70%' }} />
            </ThemeIcon>
          )}
        </Group>
      }
      rightSection={
        <TraitsDisplay
          justify='flex-end'
          size='xs'
          traitIds={[]}
          rarity={props.language.rarity}
          availability={props.language.availability ?? undefined}
        />
      }
      showButton={props.showButton}
      selected={props.selected}
      onClick={() =>
        openDrawer({
          type: 'language',
          data: {
            id: props.language.id,
            onSelect:
              props.showButton || props.showButton === undefined ? () => props.onClick(props.language) : undefined,
          },
          extra: { addToHistory: true },
        })
      }
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.language)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.language.id)}
      onOptionsCopy={() => props.onCopy?.(props.language.id)}
    />
  );
}

export function ClassArchetypeSelectionOption(props: {
  classArchetype: ClassArchetype;
  onClick: (classArchetype: ClassArchetype) => void;
  selected?: boolean;
  showButton?: boolean;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);

  // Hide deprecated options
  if (props.classArchetype.deprecated && !props.selected) return null;

  console.log('Rendering ClassArchetypeSelectionOption for', props.classArchetype);

  return (
    <BaseSelectionOption
      leftSection={
        <Group wrap='nowrap' gap={5}>
          <Box pl={8}>
            <Text fz='sm'>{props.classArchetype.name}</Text>
          </Box>
        </Group>
      }
      rightSection={<TraitsDisplay justify='flex-end' size='xs' traitIds={[]} rarity={props.classArchetype.rarity} />}
      showButton={props.showButton}
      selected={props.selected}
      onClick={() => {
        // If is 'Base Class (No Archetype)' option,
        if (props.classArchetype.id === -999) {
          // Just show the normal base class drawer
          openDrawer({
            type: 'class',
            data: {
              id: props.classArchetype.class_id,
            },
            extra: { addToHistory: true },
          });
        } else {
          openDrawer({
            type: 'class-archetype',
            data: {
              id: props.classArchetype.id,
            },
            extra: { addToHistory: true },
          });
        }
      }}
      buttonTitle='Select'
      disableButton={props.selected}
      onButtonClick={() => props.onClick(props.classArchetype)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.classArchetype.id)}
      onOptionsCopy={() => props.onCopy?.(props.classArchetype.id)}
    />
  );
}

export function CreatureSelectionOption(props: {
  creature: Creature;
  onClick: (creature: Creature) => void;
  selected?: boolean;
  hasSelected?: boolean;
  showButton?: boolean;
  previewZIndex?: number;
  includeOptions?: boolean;
  onDelete?: (id: number) => void;
  onCopy?: (id: number) => void;
}) {
  const [_drawer, openDrawer] = useAtom(drawerState);
  const [_creatureDrawer, openCreatureDrawer] = useAtom(creatureDrawerState);

  // Hide deprecated options
  if (props.creature.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Group ml={8} wrap='nowrap'>
          <Avatar
            src={props.creature.details.image_url}
            radius='sm'
            styles={{
              image: {
                objectFit: 'contain',
              },
            }}
          />
          <div style={{ flex: 1 }}>
            <Text size='sm' fw={500}>
              {props.creature.name}
            </Text>

            <Group gap={5}>
              {/* {props.creature.family_type && (
              <Badge
                variant='dot'
                size='xs'
                styles={{
                  root: {
                    // @ts-ignore
                    '--badge-dot-size': 0,
                    textTransform: 'initial',
                  },
                }}
                c='gray.6'
              >
                {props.creature.family_type}
              </Badge>
            )} */}
              {/* <Badge
              variant='dot'
              size='xs'
              styles={{
                root: {
                  // @ts-ignore
                  '--badge-dot-size': 0,
                },
              }}
              c='gray.6'
            >
              AC {props.creature.stats?.ac}
            </Badge> */}
              {/* <Badge
              variant='dot'
              size='xs'
              styles={{
                root: {
                  // @ts-ignore
                  '--badge-dot-size': 0,
                },
              }}
              c='gray.6'
            >
              {props.creature.stats?.hp.max} HP
            </Badge> */}
            </Group>
          </div>
        </Group>
      }
      // rightSection={
      //   <TraitsDisplay
      //     justify='flex-end'
      //     size='xs'
      //     traitIds={props.creature.traits ?? []}
      //     rarity={props.creature.rarity}
      //   />
      // }
      showButton={props.showButton}
      selected={props.selected}
      level={getEntityLevel(props.creature)}
      onClick={() =>
        openCreatureDrawer({
          data: {
            id: props.creature.id,
            readOnly: true,
            previewZIndex: props.previewZIndex,
          },
        })
      }
      buttonOverride={
        <Button.Group>
          <Button
            size='compact-xs'
            variant='filled'
            onClick={(e) => {
              e.stopPropagation();
              props.onClick(props.creature);
            }}
            styles={{
              section: {
                marginLeft: 3,
              },
            }}
          >
            Select
          </Button>
          <Menu shadow='md' zIndex={1000}>
            <Menu.Target>
              <Button
                size='compact-xs'
                variant='filled'
                style={{
                  borderLeft: '1px solid',
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
              >
                <IconChevronDown size='1.2rem' />
              </Button>
            </Menu.Target>

            <Menu.Dropdown>
              <Menu.Item
                onClick={(e) => {
                  e.stopPropagation();
                  props.onClick(adjustCreature(props.creature, 'ELITE'));
                }}
              >
                Elite
              </Menu.Item>
              <Menu.Item
                onClick={(e) => {
                  e.stopPropagation();
                  props.onClick(adjustCreature(props.creature, 'WEAK'));
                }}
              >
                Weak
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Button.Group>
      }
      buttonTitle='Select'
      disableButton={props.selected}
      //onButtonClick={() => props.onClick(props.creature)}
      includeOptions={props.includeOptions}
      onOptionsDelete={() => props.onDelete?.(props.creature.id)}
      onOptionsCopy={() => props.onCopy?.(props.creature.id)}
    />
  );
}

/** Select a catalog hazard without creature adjustments or authoring controls. */
export function HazardSelectionOption(props: {
  hazard: Hazard;
  onClick: (hazard: Hazard) => void;
  selected?: boolean;
  showButton?: boolean;
  previewZIndex?: number;
}) {
  const [, openDrawer] = useAtom(drawerState);

  if (props.hazard.deprecated && !props.selected) return null;

  return (
    <BaseSelectionOption
      leftSection={
        <Stack gap={0} pl='xs'>
          <Text size='sm' fw={500} c='gray.2'>
            {props.hazard.name}
          </Text>
          <Text size='xs' c='dimmed'>
            {toLabel(props.hazard.details.complexity.toLowerCase())} hazard
          </Text>
        </Stack>
      }
      level={props.hazard.level}
      selected={props.selected}
      showButton={props.showButton}
      onClick={() =>
        openDrawer({
          type: 'hazard',
          data: { hazard: props.hazard, zIndex: props.previewZIndex },
          extra: { addToHistory: true },
        })
      }
      buttonOverride={
        <Button
          aria-label={`Select ${props.hazard.name}`}
          size='compact-xs'
          variant='filled'
          disabled={props.selected}
          onClick={(event) => {
            event.stopPropagation();
            props.onClick(props.hazard);
          }}
        >
          Select
        </Button>
      }
      onButtonClick={() => props.onClick(props.hazard)}
    />
  );
}
