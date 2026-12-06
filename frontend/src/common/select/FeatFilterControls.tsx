import { ActionSymbol } from '@common/Actions';
import { IMPRINT_BG_COLOR, IMPRINT_BORDER_COLOR } from '@constants/data';
import { getCachedContent } from '@content/content-store';
import {
  ActionIcon,
  Button,
  Group,
  Indicator,
  MultiSelect,
  Pill,
  Popover,
  Stack,
  Switch,
  Text,
  Tooltip,
  UnstyledButton,
  useMantineTheme,
} from '@mantine/core';
import { Trait } from '@schemas/content';
import { IconAdjustmentsHorizontal } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import {
  countSecondaryFeatFilters,
  DEFAULT_SECONDARY_FEAT_FILTERS,
  FEAT_ACTION_FILTER_OPTIONS,
  FeatActionFilterKey,
  FeatFilterFacets,
  FeatFilterState,
  SecondaryFeatFilterState,
} from './filters';

type FeatFilterToolbarControlsProps = {
  filters: FeatFilterState;
  facets: FeatFilterFacets;
  canFilterByPrereqs: boolean;
  onTogglePrereqsMet: () => void;
  onChangeSecondary: (next: SecondaryFeatFilterState) => void;
};

/**
 * Compact Filters ActionIcon with an active-count indicator that opens a popover
 * containing the "Only prereqs met" switch alongside Action Cost, Level, and Traits.
 */
export function FeatFilterToolbarControls(props: FeatFilterToolbarControlsProps) {
  const theme = useMantineTheme();
  const [popoverOpen, setPopoverOpen] = useState(false);

  const activeSecondaryCount = countSecondaryFeatFilters(props.filters);
  const totalActiveCount = activeSecondaryCount + (props.canFilterByPrereqs && props.filters.onlyPrereqsMet ? 1 : 0);

  const traitSelectData = useMemo(() => {
    const allTraits = getCachedContent<Trait>('trait');
    const traitById = new Map<number, Trait>();
    for (const trait of allTraits) {
      traitById.set(trait.id, trait);
    }

    const availableIds = new Set<number>([...props.facets.traitIds, ...props.filters.traitIds]);
    return Array.from(availableIds)
      .map((id) => traitById.get(id))
      .filter((trait): trait is Trait => Boolean(trait?.name))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((trait) => ({
        value: String(trait.id),
        label: trait.name,
      }));
  }, [props.facets.traitIds, props.filters.traitIds]);

  const toggleAction = (key: FeatActionFilterKey) => {
    const exists = props.filters.actions.includes(key);
    const actions = exists
      ? props.filters.actions.filter((item) => item !== key)
      : [...props.filters.actions, key];
    props.onChangeSecondary({
      actions,
      levels: props.filters.levels,
      traitIds: props.filters.traitIds,
    });
  };

  const toggleLevel = (level: number) => {
    const exists = props.filters.levels.includes(level);
    const levels = exists
      ? props.filters.levels.filter((item) => item !== level)
      : [...props.filters.levels, level].sort((a, b) => a - b);
    props.onChangeSecondary({
      actions: props.filters.actions,
      levels,
      traitIds: props.filters.traitIds,
    });
  };

  const handleTraitsChange = (values: string[]) => {
    const traitIds = values
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isFinite(value));
    props.onChangeSecondary({
      actions: props.filters.actions,
      levels: props.filters.levels,
      traitIds,
    });
  };

  const resetSecondary = () => {
    props.onChangeSecondary(DEFAULT_SECONDARY_FEAT_FILTERS);
  };

  const activeBorder = '1px solid color-mix(in srgb, var(--mantine-primary-color-filled) 45%, transparent)';
  const idleBorder = `1px solid ${IMPRINT_BORDER_COLOR}`;

  return (
    <Popover
      opened={popoverOpen}
      onChange={setPopoverOpen}
      position='bottom-end'
      width={256}
      shadow='lg'
      radius='md'
      withinPortal
      zIndex={1000}
    >
      <Popover.Target>
        <Indicator
          label={totalActiveCount}
          size={15}
          offset={2}
          disabled={totalActiveCount === 0}
          color={theme.primaryColor}
        >
          <Tooltip label='Filter feats' openDelay={300} withArrow withinPortal disabled={popoverOpen}>
            <ActionIcon
              size={36}
              radius='md'
              variant={totalActiveCount > 0 || popoverOpen ? 'light' : 'subtle'}
              color={totalActiveCount > 0 || popoverOpen ? theme.primaryColor : 'gray'}
              aria-label='Filter feats'
              onClick={() => setPopoverOpen((open) => !open)}
              style={{
                border: totalActiveCount > 0 || popoverOpen ? activeBorder : idleBorder,
                backgroundColor: totalActiveCount > 0 || popoverOpen ? undefined : IMPRINT_BG_COLOR,
              }}
            >
              <IconAdjustmentsHorizontal size='1.05rem' stroke={1.8} />
            </ActionIcon>
          </Tooltip>
        </Indicator>
      </Popover.Target>

      <Popover.Dropdown p={10}>
        <Stack gap={10}>
          <Group justify='space-between' align='center'>
            <Text fz='xs' fw={600} c='gray.2'>
              Filters
            </Text>
            {totalActiveCount > 0 && (
              <UnstyledButton
                onClick={() => {
                  resetSecondary();
                  if (props.filters.onlyPrereqsMet) {
                    props.onTogglePrereqsMet();
                  }
                }}
              >
                <Text fz={11} fw={500} c={theme.primaryColor}>
                  Reset
                </Text>
              </UnstyledButton>
            )}
          </Group>

            {props.canFilterByPrereqs && (
              <Switch
                size='xs'
                label='Only prereqs met'
                checked={props.filters.onlyPrereqsMet}
                onChange={props.onTogglePrereqsMet}
              />
            )}

            <Stack gap={4}>
              <Text fz={10} fw={600} tt='uppercase' lts='0.05em' c='dimmed'>
                Action
              </Text>
              <Group gap={4} wrap='wrap'>
                {FEAT_ACTION_FILTER_OPTIONS.map((item) => {
                  const selected = props.filters.actions.includes(item.key);
                  return (
                    <Tooltip key={item.key} label={item.label} openDelay={300} withArrow withinPortal zIndex={1100}>
                      {item.actionCost ? (
                        <ActionIcon
                          h={24}
                          w={
                            item.actionCost === 'THREE-ACTIONS'
                              ? 38
                              : item.actionCost === 'TWO-ACTIONS'
                                ? 32
                                : 26
                          }
                          radius='sm'
                          variant={selected ? 'light' : 'subtle'}
                          color={selected ? theme.primaryColor : 'gray'}
                          aria-label={item.label}
                          aria-pressed={selected}
                          onClick={() => toggleAction(item.key)}
                          style={{
                            border: selected ? activeBorder : idleBorder,
                            backgroundColor: selected ? undefined : IMPRINT_BG_COLOR,
                          }}
                        >
                          <ActionSymbol
                            cost={item.actionCost}
                            size='1.25rem'
                            mx={0}
                            c={selected ? theme.primaryColor : 'gray.4'}
                          />
                        </ActionIcon>
                      ) : (
                        <Button
                          size='compact-xs'
                          h={24}
                          px={7}
                          radius='sm'
                          variant={selected ? 'light' : 'subtle'}
                          color={selected ? theme.primaryColor : 'gray'}
                          aria-label={item.label}
                          aria-pressed={selected}
                          onClick={() => toggleAction(item.key)}
                          style={{
                            border: selected ? activeBorder : idleBorder,
                            backgroundColor: selected ? undefined : IMPRINT_BG_COLOR,
                          }}
                        >
                          <Text fz={11} lh={1}>
                            {item.shortLabel}
                          </Text>
                        </Button>
                      )}
                    </Tooltip>
                  );
                })}
              </Group>
            </Stack>

            {props.facets.levels.length > 1 && (
              <Stack gap={4}>
                <Text fz={10} fw={600} tt='uppercase' lts='0.05em' c='dimmed'>
                  Level
                </Text>
                <Group gap={4} wrap='wrap'>
                  {props.facets.levels.map((level) => {
                    const selected = props.filters.levels.includes(level);
                    return (
                      <Button
                        key={level}
                        size='compact-xs'
                        h={22}
                        miw={24}
                        px={6}
                        radius='sm'
                        variant={selected ? 'light' : 'subtle'}
                        color={selected ? theme.primaryColor : 'gray'}
                        aria-pressed={selected}
                        onClick={() => toggleLevel(level)}
                        style={{
                          border: selected ? activeBorder : idleBorder,
                          backgroundColor: selected ? undefined : IMPRINT_BG_COLOR,
                        }}
                      >
                        <Text fz={11} lh={1}>
                          {level}
                        </Text>
                      </Button>
                    );
                  })}
                </Group>
              </Stack>
            )}

            {traitSelectData.length > 0 && (
              <Stack gap={4}>
                <Text fz={10} fw={600} tt='uppercase' lts='0.05em' c='dimmed'>
                  Traits
                </Text>
                <MultiSelect
                  size='xs'
                  placeholder='Filter traits...'
                  data={traitSelectData}
                  value={props.filters.traitIds.map(String)}
                  onChange={handleTraitsChange}
                  searchable
                  clearable
                  maxDropdownHeight={150}
                  comboboxProps={{ withinPortal: false }}
                />
              </Stack>
            )}
          </Stack>
        </Popover.Dropdown>
      </Popover>
  );
}

type FeatActiveFilterStripProps = {
  filters: SecondaryFeatFilterState;
  onChangeSecondary: (next: SecondaryFeatFilterState) => void;
};

/**
 * Compact removable pill strip rendered below the search bar only when at least
 * one secondary filter (Action, Level, or Trait) is active.
 */
export function FeatActiveFilterStrip(props: FeatActiveFilterStripProps) {
  const theme = useMantineTheme();
  const activeCount = countSecondaryFeatFilters(props.filters);

  const traitNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const trait of getCachedContent<Trait>('trait')) {
      map.set(trait.id, trait.name);
    }
    return map;
  }, []);

  if (activeCount === 0) return null;

  const actionSummary = props.filters.actions
    .map((key) => FEAT_ACTION_FILTER_OPTIONS.find((opt) => opt.key === key)?.shortLabel ?? key)
    .join(', ');

  const levelSummary = [...props.filters.levels].sort((a, b) => a - b).join(', ');

  return (
    <Group gap={4} wrap='wrap' align='center' justify='space-between'>
      <Group gap={4} wrap='wrap'>
        {props.filters.actions.length > 0 && (
          <Pill
            size='xs'
            withRemoveButton
            onRemove={() =>
              props.onChangeSecondary({
                ...props.filters,
                actions: [],
              })
            }
            style={{
              backgroundColor: IMPRINT_BG_COLOR,
              border: `1px solid ${IMPRINT_BORDER_COLOR}`,
            }}
          >
            <Text span fz={11} c='dimmed'>
              {'Action:\u00A0'}
            </Text>
            <Text span fz={11} c='gray.2'>
              {actionSummary}
            </Text>
          </Pill>
        )}

        {props.filters.levels.length > 0 && (
          <Pill
            size='xs'
            withRemoveButton
            onRemove={() =>
              props.onChangeSecondary({
                ...props.filters,
                levels: [],
              })
            }
            style={{
              backgroundColor: IMPRINT_BG_COLOR,
              border: `1px solid ${IMPRINT_BORDER_COLOR}`,
            }}
          >
            <Text span fz={11} c='dimmed'>
              {'Lvl:\u00A0'}
            </Text>
            <Text span fz={11} c='gray.2'>
              {levelSummary}
            </Text>
          </Pill>
        )}

        {props.filters.traitIds.map((traitId) => (
          <Pill
            key={traitId}
            size='xs'
            withRemoveButton
            onRemove={() =>
              props.onChangeSecondary({
                ...props.filters,
                traitIds: props.filters.traitIds.filter((id) => id !== traitId),
              })
            }
            style={{
              backgroundColor: IMPRINT_BG_COLOR,
              border: `1px solid ${IMPRINT_BORDER_COLOR}`,
            }}
          >
            <Text span fz={11} c='dimmed'>
              {'Trait:\u00A0'}
            </Text>
            <Text span fz={11} c='gray.2'>
              {traitNameById.get(traitId) ?? `#${traitId}`}
            </Text>
          </Pill>
        ))}
      </Group>

      <UnstyledButton onClick={() => props.onChangeSecondary(DEFAULT_SECONDARY_FEAT_FILTERS)}>
        <Text fz={11} fw={500} c={theme.primaryColor}>
          Clear
        </Text>
      </UnstyledButton>
    </Group>
  );
}

