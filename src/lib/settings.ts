import type { FilterState, ViewMode, SankeyMetric, ExperimentalSubView, NodeIndicatorMetric, NodeDisplayOptions, ColorScheme, AppPalette, Theme } from './types';
import { APP_PALETTE_ORDER } from './types';
import { DENSITY_PRESETS } from './density';
import type { CompareMetric } from './compare';
import type { HighlightColor, HighlightStyle } from './annotations';
import { isHighlightColor, isHighlightStyle } from './annotations';
import type { AiProviderId, AiSectionId } from './ai/types';
import { DEFAULT_ANTHROPIC_MODEL } from './ai/prompts';

const SETTINGS_KEY = 'ora-explain-viz-settings';
const SETTINGS_VERSION = 1;

/** Tree view orientation: top-down (root on top) or left-to-right (root on the left). */
export type TreeLayoutDirection = 'TB' | 'LR';
/** Tree minimap visibility: 'auto' shows it only for larger (visible) trees. Off by default; toggled from the command palette only. */
export type TreeMinimapMode = 'auto' | 'on' | 'off';
export const TREE_LAYOUT_DIRECTIONS: readonly TreeLayoutDirection[] = ['TB', 'LR'];
export const TREE_MINIMAP_MODES: readonly TreeMinimapMode[] = ['auto', 'on', 'off'];

/**
 * User settings that persist across sessions.
 * Note: We don't persist searchText, minCost slider values, operation/predicate
 * type filters, or raw input data since those are typically session-specific.
 */
export interface UserSettings {
  version: number;

  // View settings
  viewMode: ViewMode;
  sankeyMetric: SankeyMetric;
  experimentalSubView: ExperimentalSubView;
  nodeIndicatorMetric: NodeIndicatorMetric;
  colorScheme: ColorScheme;
  /** App palette: re-skins neutral surfaces + accent (see index.css). */
  palette: AppPalette;

  // UI panel states
  inputPanelCollapsed: boolean;
  filterPanelCollapsed: boolean;
  /** Focus mode: docked side panels give way to floating instruments. */
  focusMode: boolean;

  // Filter display options (checkboxes)
  animateEdges: boolean;
  scaleEdgeWidth: boolean;
  focusSelection: boolean;
  nodeDisplayOptions: NodeDisplayOptions;

  // Hotspots
  hotspotsEnabled: boolean;

  // Advisor suggestion hints (the "consider…" recommendation lines on findings)
  showAdvisorSuggestions: boolean;

  /** Show the "Analysis overview" card over the visualization when a plan is first loaded. */
  showAnalysisOverview: boolean;

  // Comparison metrics
  compareMetrics: CompareMetric[];

  // Highlight brush (the tree's hover toolbar paints with it). The brush *style*
  // is `highlightStyle`, which also stays the fallback for legacy highlights
  // saved without a style of their own.
  highlightStyle: HighlightStyle;
  highlightBrushColor: HighlightColor;

  // Tree view layout
  treeLayoutDirection: TreeLayoutDirection;
  treeMinimap: TreeMinimapMode;
  /** Hints lens: pin every hinted operation (Hint Report + outline decisions) and dim the rest. */
  hintLens: boolean;

  // AI analysis (non-secret preferences; keys live in sessionStorage — see lib/ai/secrets.ts)
  aiProvider: AiProviderId;
  aiAnthropicModel: string;
  aiOpenAiBaseUrl: string;
  aiOpenAiModel: string;
  aiSections: Record<AiSectionId, boolean>;

  // Agent handoff export: the user's include/exclude choices per section id
  // (unset ids use the section's default) and whether to embed the skill playbook.
  agentHandoffSections: Record<string, boolean>;
  agentHandoffPlaybook: boolean;
}

export const defaultNodeDisplayOptions: NodeDisplayOptions = { ...DENSITY_PRESETS.compact };

/**
 * Default tree behaviour toggles (edge animation, edge width scaled by rows,
 * dimming everything outside the selected path). Shared by the settings
 * defaults, the initial filter state and "Reset defaults" in Customize view.
 */
export const defaultBehaviourOptions: Readonly<Pick<UserSettings, 'animateEdges' | 'scaleEdgeWidth' | 'focusSelection'>> = {
  animateEdges: false,
  scaleEdgeWidth: true,
  focusSelection: true,
};

export const defaultAiSections: Record<AiSectionId, boolean> = {
  sql: true,
  predicates: true,
  notes: true,
  binds: true,
  hints: true,
  monitorMeta: true,
  ash: true,
  signals: true,
  advisor: true,
  metadata: true,
};

const VALID_COLOR_SCHEMES: ColorScheme[] = ['contrast', 'semantic', 'estact', 'rail', 'ticker', 'stripe', 'tinted', 'terminal'];
const VALID_PALETTES: AppPalette[] = APP_PALETTE_ORDER;
export const VALID_EXPERIMENTAL_SUB_VIEWS: ExperimentalSubView[] = ['scatter', 'timeline', 'waterfall', 'morph', 'waits', 'replay', 'cinema'];

const defaultSettings: UserSettings = {
  version: SETTINGS_VERSION,
  viewMode: 'hierarchical',
  sankeyMetric: 'rows',
  experimentalSubView: 'cinema',
  nodeIndicatorMetric: 'cost',
  colorScheme: 'semantic',
  palette: 'slate',
  hotspotsEnabled: true,
  showAdvisorSuggestions: false,
  showAnalysisOverview: true,
  inputPanelCollapsed: false,
  filterPanelCollapsed: true,
  focusMode: false,
  ...defaultBehaviourOptions,
  nodeDisplayOptions: defaultNodeDisplayOptions,
  compareMetrics: ['cost', 'actualRows', 'actualTime'],
  highlightStyle: 'circle',
  highlightBrushColor: 'red',
  treeLayoutDirection: 'TB',
  treeMinimap: 'off',
  hintLens: false,
  aiProvider: 'anthropic',
  aiAnthropicModel: DEFAULT_ANTHROPIC_MODEL,
  aiOpenAiBaseUrl: '',
  aiOpenAiModel: '',
  aiSections: defaultAiSections,
  agentHandoffSections: {},
  agentHandoffPlaybook: false,
};

/**
 * Default app palette for a given theme. Dark theme defaults to Graphite;
 * light theme keeps the built-in Slate look. Only applies when the user
 * hasn't already saved a palette choice.
 */
function getDefaultPalette(theme?: Theme): AppPalette {
  return theme === 'dark' ? 'graphite' : 'slate';
}

/**
 * Load user settings from localStorage, falling back to defaults.
 * Pass the current theme so an unset palette defaults appropriately
 * (Graphite for dark, Slate for light).
 */
export function loadSettings(theme?: Theme): UserSettings {
  const themedDefaults: UserSettings = { ...defaultSettings, palette: getDefaultPalette(theme) };

  if (typeof window === 'undefined') {
    return themedDefaults;
  }

  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    if (!stored) {
      return themedDefaults;
    }

    const parsed = JSON.parse(stored) as Partial<UserSettings>;

    // Drop color schemes that no longer exist (removed themes fall back to the default)
    if (parsed.colorScheme && !VALID_COLOR_SCHEMES.includes(parsed.colorScheme)) {
      delete parsed.colorScheme;
    }

    // Drop palettes that no longer exist (removed palettes fall back to the default)
    if (parsed.palette && !VALID_PALETTES.includes(parsed.palette)) {
      delete parsed.palette;
    }

    // The flame graph view was removed; settings that remembered it open Experimental.
    if ((parsed.viewMode as string | undefined) === 'flame') {
      parsed.viewMode = 'experimental';
    }
    delete (parsed as Record<string, unknown>).flameMetric;

    // Drop experimental sub-views that no longer exist (removed views fall back to the default)
    if (parsed.experimentalSubView && !VALID_EXPERIMENTAL_SUB_VIEWS.includes(parsed.experimentalSubView)) {
      delete parsed.experimentalSubView;
    }

    // Drop unknown highlight brush values (fall back to the defaults)
    if (parsed.highlightStyle !== undefined && !isHighlightStyle(parsed.highlightStyle)) {
      delete parsed.highlightStyle;
    }
    if (parsed.highlightBrushColor !== undefined && !isHighlightColor(parsed.highlightBrushColor)) {
      delete parsed.highlightBrushColor;
    }

    // Drop unknown tree layout values (fall back to the defaults)
    if (parsed.treeLayoutDirection && !TREE_LAYOUT_DIRECTIONS.includes(parsed.treeLayoutDirection)) {
      delete parsed.treeLayoutDirection;
    }
    if (parsed.treeMinimap && !TREE_MINIMAP_MODES.includes(parsed.treeMinimap)) {
      delete parsed.treeMinimap;
    }
    if (parsed.hintLens !== undefined && typeof parsed.hintLens !== 'boolean') {
      delete parsed.hintLens;
    }
    if (parsed.agentHandoffSections !== undefined && !isBooleanRecord(parsed.agentHandoffSections)) {
      delete parsed.agentHandoffSections;
    }
    if (parsed.agentHandoffPlaybook !== undefined && typeof parsed.agentHandoffPlaybook !== 'boolean') {
      delete parsed.agentHandoffPlaybook;
    }

    // Handle version migrations in the future
    if (parsed.version !== SETTINGS_VERSION) {
      // For now, just merge with defaults
      return { ...themedDefaults, ...parsed, version: SETTINGS_VERSION };
    }

    // Merge with defaults to handle any missing keys
    return {
      ...themedDefaults,
      ...parsed,
      nodeDisplayOptions: {
        ...defaultNodeDisplayOptions,
        ...parsed.nodeDisplayOptions,
      },
      aiSections: {
        ...defaultAiSections,
        ...parsed.aiSections,
      },
    };
  } catch {
    console.warn('Failed to load settings from localStorage');
    return themedDefaults;
  }
}

function isBooleanRecord(value: unknown): value is Record<string, boolean> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.values(value).every((v) => typeof v === 'boolean');
}

/**
 * Save user settings to localStorage.
 */
export function saveSettings(settings: Partial<UserSettings>): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    const current = loadSettings();
    const updated: UserSettings = {
      ...current,
      ...settings,
      version: SETTINGS_VERSION,
      nodeDisplayOptions: settings.nodeDisplayOptions
        ? { ...current.nodeDisplayOptions, ...settings.nodeDisplayOptions }
        : current.nodeDisplayOptions,
      aiSections: settings.aiSections
        ? { ...current.aiSections, ...settings.aiSections }
        : current.aiSections,
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(updated));
  } catch {
    console.warn('Failed to save settings to localStorage');
  }
}

/**
 * Extract persistable filter settings from FilterState.
 * Operation/predicate type filters are intentionally excluded — restoring them
 * on the next session would silently hide plan nodes.
 */
export function extractFilterSettings(
  filters: FilterState
): Pick<
  UserSettings,
  'animateEdges' | 'scaleEdgeWidth' | 'focusSelection' | 'nodeDisplayOptions'
> {
  return {
    animateEdges: filters.animateEdges,
    scaleEdgeWidth: filters.scaleEdgeWidth,
    focusSelection: filters.focusSelection,
    nodeDisplayOptions: filters.nodeDisplayOptions,
  };
}

/**
 * Apply saved settings to initial filter state.
 */
export function applySettingsToFilters(
  filters: FilterState,
  settings: UserSettings
): FilterState {
  return {
    ...filters,
    animateEdges: settings.animateEdges,
    scaleEdgeWidth: settings.scaleEdgeWidth,
    focusSelection: settings.focusSelection,
    nodeDisplayOptions: settings.nodeDisplayOptions,
  };
}
