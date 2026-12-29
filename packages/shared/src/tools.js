export const TOOL_CATEGORIES = [
  { id: 'selection', label: 'Selection & Navigation' },
  { id: 'shapes', label: 'Shapes' },
  { id: 'drawing', label: 'Drawing' },
  { id: 'text', label: 'Text' },
  { id: 'additional', label: 'Additional Tools' },
];

export const EDITOR_TOOLS = [
  {
    id: 'move',
    label: 'Move',
    category: 'selection',
    icon: 'ico-move',
    shortcut: 'V',
    keyMatch: { key: 'v', shift: false },
    status: 'active',
    tooltip: 'Move',
    description: 'Select and inspect nodes on canvas',
  },
  {
    id: 'hand',
    label: 'Hand',
    category: 'selection',
    icon: 'ico-hand',
    shortcut: 'H',
    keyMatch: { key: 'h', shift: false },
    status: 'active',
    tooltip: 'Hand pan',
    description: 'Pan the canvas viewport',
  },
  {
    id: 'frame',
    label: 'Frame',
    category: 'shapes',
    icon: 'ico-frame',
    shortcut: 'F',
    keyMatch: { key: 'f', shift: false },
    status: 'active',
    tooltip: 'Frame',
    description: 'Draw a container frame on canvas',
  },
  {
    id: 'section',
    label: 'Section',
    category: 'shapes',
    icon: 'ico-section',
    shortcut: 'Shift+S',
    keyMatch: { key: 's', shift: true },
    status: 'active',
    tooltip: 'Section',
    description: 'Draw a section container on canvas',
  },
  {
    id: 'rectangle',
    label: 'Rectangle',
    category: 'shapes',
    icon: 'ico-rect',
    shortcut: 'R',
    keyMatch: { key: 'r', shift: false },
    status: 'active',
    tooltip: 'Rectangle',
    description: 'Draw a rectangle shape on canvas',
  },
  {
    id: 'ellipse',
    label: 'Ellipse',
    category: 'shapes',
    icon: 'ico-ellipse',
    shortcut: 'O',
    keyMatch: { key: 'o', shift: false },
    status: 'active',
    tooltip: 'Ellipse',
    description: 'Draw an ellipse shape on canvas',
  },
  {
    id: 'line',
    label: 'Line',
    category: 'shapes',
    icon: 'ico-line',
    shortcut: 'L',
    keyMatch: { key: 'l', shift: false },
    status: 'active',
    tooltip: 'Line',
    description: 'Draw a line segment on canvas',
  },
  {
    id: 'arrow',
    label: 'Arrow',
    category: 'shapes',
    icon: 'ico-arrow',
    shortcut: 'Shift+L',
    keyMatch: { key: 'l', shift: true },
    status: 'active',
    tooltip: 'Arrow',
    description: 'Draw a directional arrow on canvas',
  },
  {
    id: 'pen',
    label: 'Pen',
    category: 'drawing',
    icon: 'ico-pen',
    shortcut: 'P',
    keyMatch: { key: 'p', shift: false },
    status: 'active',
    tooltip: 'Pen',
    description: 'Create and edit Bézier vector paths',
  },
  {
    id: 'text',
    label: 'Text',
    category: 'text',
    icon: 'ico-text',
    shortcut: 'T',
    keyMatch: { key: 't', shift: false },
    status: 'active',
    tooltip: 'Text',
    description: 'Click or drag to create and edit text on canvas',
  },
  {
    id: 'comment',
    label: 'Comment',
    category: 'additional',
    icon: 'ico-comment',
    shortcut: 'C',
    keyMatch: { key: 'c', shift: false },
    status: 'placeholder',
    tooltip: 'Comment (Placeholder)',
    description: 'Comments UI preview',
  },
];

export const EDITOR_TOOL_GROUPS = TOOL_CATEGORIES.map((category) => ({
  ...category,
  tools: EDITOR_TOOLS.filter((tool) => tool.category === category.id),
}));

const TOOL_MAP = new Map(EDITOR_TOOLS.map((tool) => [tool.id, tool]));

/**
 * Functional Bottom Toolbar split-button groups covering all 11 existing tools.
 * Multi-tool groups expose an upward dropdown via a dedicated chevron trigger;
 * single-tool groups remain plain direct buttons. Zero fabricated tools added.
 */
const TOOLBAR_GROUP_SPECS = [
  { id: 'selection', label: 'Move & Navigation', defaultToolId: 'move', toolIds: ['move', 'hand'] },
  { id: 'containers', label: 'Frame & Section', defaultToolId: 'frame', toolIds: ['frame', 'section'] },
  { id: 'shapes', label: 'Shapes', defaultToolId: 'rectangle', toolIds: ['rectangle', 'ellipse', 'line', 'arrow'] },
  { id: 'pen', label: 'Pen', defaultToolId: 'pen', toolIds: ['pen'] },
  { id: 'text', label: 'Text', defaultToolId: 'text', toolIds: ['text'] },
  { id: 'comment', label: 'Comment', defaultToolId: 'comment', toolIds: ['comment'] },
];

export const TOOLBAR_GROUPS = TOOLBAR_GROUP_SPECS.map((spec) => {
  const tools = spec.toolIds.map((id) => TOOL_MAP.get(id)).filter(Boolean);
  return {
    id: spec.id,
    label: spec.label,
    defaultToolId: spec.defaultToolId,
    hasDropdown: tools.length > 1,
    tools,
  };
});

const TOOL_TO_GROUP_MAP = new Map();
for (const group of TOOLBAR_GROUPS) {
  for (const tool of group.tools) {
    TOOL_TO_GROUP_MAP.set(tool.id, group);
  }
}

export function getToolbarGroupForTool(toolId) {
  return TOOL_TO_GROUP_MAP.get(toolId) || null;
}

export function getToolById(toolId) {
  return TOOL_MAP.get(toolId) || null;
}

export function isPlaceholderTool(toolId) {
  const tool = TOOL_MAP.get(toolId);
  return tool ? tool.status !== 'active' : false;
}

export function matchToolShortcut(key, { shiftKey = false } = {}) {
  const normalized = String(key || '').toLowerCase();
  return EDITOR_TOOLS.find(
    (tool) => tool.keyMatch.key === normalized && tool.keyMatch.shift === Boolean(shiftKey),
  ) || null;
}

/**
 * Computes which tools remain inline vs overflow into the upward More dropdown.
 * Guarantees icons never shrink, wrap, or disappear.
 */
export function computeToolbarOverflowSplit({
  tools = EDITOR_TOOLS,
  availableWidth,
  toolWidth = 32,
  toolGap = 3,
  dividerWidth = 9,
  moreButtonWidth = 35,
} = {}) {
  const safeAvailable = Number.isFinite(availableWidth) ? Math.max(0, availableWidth) : 0;

  function measureToolsWidth(list) {
    if (list.length === 0) return 0;
    let total = 0;
    let prevCategory = null;
    for (let i = 0; i < list.length; i += 1) {
      const tool = list[i];
      if (i > 0) total += toolGap;
      if (prevCategory !== null && prevCategory !== tool.category) {
        total += dividerWidth + toolGap;
      }
      total += toolWidth;
      prevCategory = tool.category;
    }
    return total;
  }

  if (measureToolsWidth(tools) <= safeAvailable) {
    return {
      visibleIds: tools.map((t) => t.id),
      overflowTools: [],
    };
  }

  const budgetWithMore = Math.max(0, safeAvailable - moreButtonWidth - toolGap);
  const visible = [];
  for (let i = 0; i < tools.length; i += 1) {
    const candidate = [...visible, tools[i]];
    if (measureToolsWidth(candidate) <= budgetWithMore) {
      visible.push(tools[i]);
    } else {
      break;
    }
  }

  return {
    visibleIds: visible.map((t) => t.id),
    overflowTools: tools.slice(visible.length),
  };
}

/**
 * Computes which bottom toolbar groups remain inline vs overflow into the More menu.
 * Split groups reserve width for both the primary button and its chevron trigger.
 */
export function computeToolbarGroupOverflowSplit({
  groups = TOOLBAR_GROUPS,
  availableWidth,
  singleWidth = 32,
  splitWidth = 48,
  groupGap = 4,
  moreButtonWidth = 35,
} = {}) {
  const safeAvailable = Number.isFinite(availableWidth) ? Math.max(0, availableWidth) : 0;

  function measureGroupsWidth(list) {
    if (list.length === 0) return 0;
    let total = 0;
    for (let i = 0; i < list.length; i += 1) {
      if (i > 0) total += groupGap;
      total += list[i].hasDropdown ? splitWidth : singleWidth;
    }
    return total;
  }

  if (measureGroupsWidth(groups) <= safeAvailable) {
    return {
      visibleGroupIds: groups.map((g) => g.id),
      overflowGroups: [],
      overflowTools: [],
    };
  }

  const budgetWithMore = Math.max(0, safeAvailable - moreButtonWidth - groupGap);
  const visible = [];
  for (let i = 0; i < groups.length; i += 1) {
    const candidate = [...visible, groups[i]];
    if (measureGroupsWidth(candidate) <= budgetWithMore) {
      visible.push(groups[i]);
    } else {
      break;
    }
  }

  const overflowGroups = groups.slice(visible.length);
  return {
    visibleGroupIds: visible.map((g) => g.id),
    overflowGroups,
    overflowTools: overflowGroups.flatMap((g) => g.tools),
  };
}
