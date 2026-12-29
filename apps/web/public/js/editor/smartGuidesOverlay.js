const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Pooled SVG overlay renderer for Smart Alignment Guides & Centered Item lines.
 * Zero DOM allocation during pointer drags; reuses `<line>` elements and dirty-checks attributes.
 */
export function createSmartGuidesOverlay({ svgEl, canvasEngine }) {
  const linePool = [];
  let lastVisible = false;
  let lastViewBox = '';

  function setAttrIfChanged(el, name, value) {
    const str = String(value);
    if (el.getAttribute(name) !== str) {
      el.setAttribute(name, str);
    }
  }

  function hasHiddenAttr(el) {
    if (typeof el.hasAttribute === 'function') {
      return el.hasAttribute('hidden');
    }
    return Boolean(el.hidden);
  }

  /**
   * Toggle visibility on `<svg>` using the DOM `hidden` attribute.
   * On real browsers, `SVGElement.hidden` is NOT reflected to the `hidden` attribute
   * (unlike `HTMLElement`), so CSS `[hidden] { display: none !important; }` would keep
   * the SVG permanently hidden if only the JS property were mutated.
   */
  function setSvgHidden(shouldHide) {
    const hide = Boolean(shouldHide);
    if (hide) {
      if (typeof svgEl.setAttribute === 'function' && !hasHiddenAttr(svgEl)) {
        svgEl.setAttribute('hidden', '');
      }
    } else if (typeof svgEl.removeAttribute === 'function' && hasHiddenAttr(svgEl)) {
      svgEl.removeAttribute('hidden');
    }
    // Keep expando mirrored for plain-object mocks and debugging consistency.
    svgEl.hidden = hide;
  }

  function clear() {
    if (!svgEl) return;
    for (let i = 0; i < linePool.length; i += 1) {
      if (linePool[i].getAttribute('display') !== 'none') {
        linePool[i].setAttribute('display', 'none');
      }
    }
    if (lastVisible || !hasHiddenAttr(svgEl)) {
      setSvgHidden(true);
      lastVisible = false;
    }
  }

  if (svgEl) {
    setAttrIfChanged(svgEl, 'preserveAspectRatio', 'none');
    setAttrIfChanged(svgEl, 'aria-hidden', 'true');
  }

  function sync(guides) {
    if (!svgEl || !canvasEngine) return;
    if (!Array.isArray(guides) || guides.length === 0) {
      clear();
      return;
    }

    const vp = canvasEngine.getViewport();
    const vpW = Math.max(1, Number(vp?.width) || 1);
    const vpH = Math.max(1, Number(vp?.height) || 1);
    const viewBox = `0 0 ${vpW} ${vpH}`;
    if (viewBox !== lastViewBox) {
      setAttrIfChanged(svgEl, 'viewBox', viewBox);
      lastViewBox = viewBox;
    }

    if (!lastVisible || hasHiddenAttr(svgEl)) {
      setSvgHidden(false);
      lastVisible = true;
    }

    let appended = false;
    const frag = guides.length > linePool.length ? document.createDocumentFragment() : null;

    for (let i = 0; i < guides.length; i += 1) {
      const guide = guides[i];
      let lineEl = linePool[i];
      if (!lineEl) {
        lineEl = document.createElementNS(SVG_NS, 'line');
        lineEl.setAttribute('class', 'smart-guide-line');
        lineEl.setAttribute('shape-rendering', 'crispEdges');
        linePool.push(lineEl);
        frag.appendChild(lineEl);
        appended = true;
      }

      let x1;
      let y1;
      let x2;
      let y2;
      if (guide.axis === 'x') {
        const p1 = canvasEngine.documentToViewport({ x: guide.position, y: guide.from });
        const p2 = canvasEngine.documentToViewport({ x: guide.position, y: guide.to });
        x1 = Math.round(p1.x) + 0.5;
        x2 = x1;
        y1 = Math.round(p1.y);
        y2 = Math.round(p2.y);
      } else {
        const p1 = canvasEngine.documentToViewport({ x: guide.from, y: guide.position });
        const p2 = canvasEngine.documentToViewport({ x: guide.to, y: guide.position });
        y1 = Math.round(p1.y) + 0.5;
        y2 = y1;
        x1 = Math.round(p1.x);
        x2 = Math.round(p2.x);
      }

      const axisClass = guide.axis === 'x' ? 'is-axis-x' : 'is-axis-y';
      const nextClass = guide.source === 'viewport' || guide.isViewportCenter
        ? `smart-guide-line ${axisClass} is-viewport-center`
        : guide.isCenter
          ? `smart-guide-line ${axisClass} is-center`
          : `smart-guide-line ${axisClass}`;

      if (lineEl.getAttribute('class') !== nextClass) {
        lineEl.setAttribute('class', nextClass);
      }
      setAttrIfChanged(lineEl, 'data-guide-axis', guide.axis);
      setAttrIfChanged(lineEl, 'data-guide-source', guide.source || 'sibling');
      setAttrIfChanged(lineEl, 'data-guide-match', guide.matchType || (guide.isCenter ? 'center' : 'edge'));
      setAttrIfChanged(lineEl, 'data-guide-center', guide.isCenter ? 'true' : 'false');
      setAttrIfChanged(lineEl, 'x1', x1);
      setAttrIfChanged(lineEl, 'y1', y1);
      setAttrIfChanged(lineEl, 'x2', x2);
      setAttrIfChanged(lineEl, 'y2', y2);
      if (lineEl.getAttribute('display') !== null) {
        lineEl.removeAttribute('display');
      }
    }

    if (appended && frag) {
      svgEl.appendChild(frag);
    }

    for (let i = guides.length; i < linePool.length; i += 1) {
      if (linePool[i].getAttribute('display') !== 'none') {
        linePool[i].setAttribute('display', 'none');
      }
    }
  }

  return { sync, clear };
}
