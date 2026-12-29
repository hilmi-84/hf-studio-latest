export const WEB_TO_FRAME_LIMITS = Object.freeze({
  MAX_URL_LENGTH: 2048,
  NAVIGATION_TIMEOUT_MS: 20000,
  CAPTURE_TIMEOUT_MS: 35000,
  SETTLE_DELAY_MS: 450,
  MAX_REDIRECTS: 5,
  MAX_DOM_NODES: 600,
  MAX_DOM_DEPTH: 24,
  MAX_PAGE_CAPTURE_HEIGHT: 6000,
  MAX_ASSETS_PER_IMPORT: 40,
  MAX_SINGLE_ASSET_BYTES: 2 * 1024 * 1024,
  MAX_TOTAL_ASSETS_BYTES: 12 * 1024 * 1024,
  ASSET_FETCH_TIMEOUT_MS: 8000,
  PREVIEW_SESSION_TTL_MS: 10 * 60 * 1000,
  MAX_PREVIEW_SESSIONS_PER_USER: 3,
});

export const WEB_TO_FRAME_VIEWPORTS = Object.freeze({
  desktop: Object.freeze({
    id: 'desktop',
    label: 'Desktop (1440×900)',
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  }),
  mobile: Object.freeze({
    id: 'mobile',
    label: 'Mobile (390×844)',
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  }),
});

export const DIAGNOSTIC_CATEGORIES = Object.freeze({
  RECONSTRUCTED: 'reconstructed',
  APPROXIMATED: 'approximated',
  UNSUPPORTED: 'unsupported',
  FAILED_EXTRACTION: 'failedExtraction',
});

export const UNSUPPORTED_INTERACTIVE_TAGS = Object.freeze(new Set([
  'SCRIPT',
  'NOSCRIPT',
  'STYLE',
  'LINK',
  'META',
  'TITLE',
  'BASE',
  'HEAD',
  'TEMPLATE',
  'SLOT',
  'IFRAME',
  'FRAME',
  'FRAMESET',
  'OBJECT',
  'EMBED',
  'APPLET',
  'VIDEO',
  'AUDIO',
  'CANVAS',
  'MAP',
  'AREA',
]));

export const UNSUPPORTED_CSS_FEATURES = Object.freeze([
  'cssAnimations',
  'cssTransitions',
  'backdropFilter',
  'complexFilter',
  'clipPath',
  'maskImage',
  'pseudoElementContent',
  'repeatingGradient',
  'textShadow',
  'stickyFixedViewport',
  'cssTransform3d',
  'cssGridAutoFlowComplex',
]);
