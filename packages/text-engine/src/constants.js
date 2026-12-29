export const TEXT_ENGINE_INFO = Object.freeze({
  name: '@hf-fig/text-engine',
  stage: 'STAGE-09',
  version: '0.10.0',
});

export const GENERIC_CSS_FONT_FAMILIES = Object.freeze(new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
]));

export const FONT_FAMILIES = Object.freeze([
  'Inter',
  'Arial',
  'Helvetica',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'monospace',
  'sans-serif',
  'serif',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  'cursive',
  'fantasy',
]);

export const FONT_STACK_BY_FAMILY = Object.freeze({
  Inter: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  Arial: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
  Helvetica: 'Helvetica, "Helvetica Neue", Arial, sans-serif',
  Georgia: 'Georgia, "Times New Roman", Times, serif',
  'Times New Roman': '"Times New Roman", Times, Georgia, serif',
  'Courier New': '"Courier New", Courier, monospace',
  monospace: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Courier New", monospace',
  'sans-serif': '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", Times, serif',
  'system-ui': 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  'ui-sans-serif': 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  'ui-serif': 'ui-serif, Georgia, Cambria, "Times New Roman", serif',
  'ui-monospace': 'ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, monospace',
  'ui-rounded': 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", system-ui, sans-serif',
  cursive: '"Apple Chancery", "Comic Sans MS", "Snell Roundhand", cursive',
  fantasy: 'Papyrus, Impact, Copperplate, fantasy',
});

export const FONT_FAMILY_CHAR_FACTORS = Object.freeze({
  Inter: 0.54,
  Arial: 0.55,
  Helvetica: 0.55,
  Georgia: 0.56,
  'Times New Roman': 0.52,
  'Courier New': 0.6,
  monospace: 0.6,
  'sans-serif': 0.55,
  serif: 0.54,
  'system-ui': 0.54,
  'ui-sans-serif': 0.54,
  'ui-serif': 0.54,
  'ui-monospace': 0.6,
  'ui-rounded': 0.55,
  cursive: 0.56,
  fantasy: 0.58,
});

export const FONT_WEIGHTS = Object.freeze([100, 200, 300, 400, 500, 600, 700, 800, 900]);

export const FONT_STYLES = Object.freeze(['normal', 'italic']);

export const TEXT_ALIGNS = Object.freeze(['left', 'center', 'right', 'justify']);

export const VERTICAL_ALIGNS = Object.freeze(['top', 'center', 'bottom']);

export const TEXT_DECORATIONS = Object.freeze(['none', 'underline', 'strikethrough']);

export const TEXT_TRANSFORMS = Object.freeze(['none', 'uppercase', 'lowercase', 'capitalize']);

export const AUTO_RESIZE_MODES = Object.freeze(['width', 'height', 'none']);

export const MIN_FONT_SIZE = 1;
export const MAX_FONT_SIZE = 1000;
export const MIN_LINE_HEIGHT = 0.5;
export const MAX_LINE_HEIGHT = 10;
export const MIN_LETTER_SPACING = -50;
export const MAX_LETTER_SPACING = 200;
export const MIN_PARAGRAPH_SPACING = 0;
export const MAX_PARAGRAPH_SPACING = 500;
export const MIN_TEXT_BOX_SIZE = 4;
export const MAX_TEXT_LAYER_NAME_LENGTH = 36;

export const DEFAULT_TEXT_FILL_COLOR = '#FFFFFF';
export const DEFAULT_TEXT_FILL_OPACITY = 1;
export const DEFAULT_TEXT_CHARACTERS = 'Text';

export const DEFAULT_TEXT_STYLE = Object.freeze({
  characters: DEFAULT_TEXT_CHARACTERS,
  fontFamily: 'Inter',
  fontSize: 16,
  fontWeight: 400,
  fontStyle: 'normal',
  textAlign: 'left',
  verticalAlign: 'top',
  lineHeight: 1.2,
  letterSpacing: 0,
  paragraphSpacing: 0,
  textDecoration: 'none',
  textTransform: 'none',
  autoResize: 'height',
});
