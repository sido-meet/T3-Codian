import { addIcon } from 'obsidian';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Custom Obsidian icon id registered via addIcon() for Ribbon, tab header, and welcome screen. */
export const PLUGIN_ICON_ID = 't3-codian';

/**
 * Option B: Geometric "T3" monogram with a subtle 4-point star in the top-right.
 * Authored for Obsidian's addIcon() 0 0 100 100 viewport using currentColor so it adapts to all themes.
 */
export const PLUGIN_ICON_SVG = [
  '<path d="M12 28H52M32 28V82" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>',
  '<path d="M54 38H79L64 55H77C84 55 89 60 89 68.5C89 76.5 83 82 73 82H54" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>',
  '<path d="M82 10L84.7 17.3L92 20L84.7 22.7L82 30L79.3 22.7L72 20L79.3 17.3Z" fill="currentColor"/>',
].join('');

/** Registers the custom T3-Codian icon with Obsidian's icon registry (idempotent). */
export function registerPluginIcon(): void {
  if (typeof addIcon === 'function') {
    addIcon(PLUGIN_ICON_ID, PLUGIN_ICON_SVG);
  }
}

export type AgentBrand = 'codex' | 'claude' | 'antigravity' | 'gemini' | 'custom';

export interface AgentIconInfo {
  provider: string;
  driver?: string;
  displayName?: string;
}

export interface ResolvedAgentIcon {
  brand: AgentBrand;
  letter?: string;
}

const OPENAI_PATH = 'M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08-4.778 2.758a.795.795 0 0 0-.393.681zm1.097-2.365 2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5Z';
const CLAUDE_PATH = 'M12 2.2 13.4 9l5.5-4.2-3.4 6 6.7-.9-5.9 3.6 5.9 3.6-6.7-.9 3.4 6-5.5-4.2L12 21.8 10.6 15l-5.5 4.2 3.4-6-6.7.9 5.9-3.6-5.9-3.6 6.7.9-3.4-6L10.6 9Z';
const ANTIGRAVITY_PATH = 'M4.8 19.5c2.2-5.4 4.6-13.2 7.2-13.2s5 7.8 7.2 13.2c.4.9-.8 1.5-1.6.9-1.7-1.3-3.5-2.7-5.6-2.7s-3.9 1.4-5.6 2.7c-.8.6-2 0-1.6-.9Z';
const GEMINI_PATH = 'M12 2c.6 5.2 4.8 9.4 10 10-5.2.6-9.4 4.8-10 10-.6-5.2-4.8-9.4-10-10 5.2-.6 9.4-4.8 10-10Z';

let gradientSeq = 0;

function extractBadgeLetter(displayName?: string, provider?: string): string {
  for (const candidate of [displayName, provider]) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/[A-Za-z0-9\u4e00-\u9fff]/);
    if (match) return match[0].toUpperCase();
  }
  const fallback = displayName?.trim() || provider?.trim() || 'A';
  return (Array.from(fallback)[0] ?? 'A').toUpperCase();
}

function matchBrand(text?: string): Exclude<AgentBrand, 'custom'> | undefined {
  const normalized = text?.trim().toLowerCase() ?? '';
  if (!normalized) return undefined;
  if (normalized.includes('claude') || normalized.includes('anthropic')) return 'claude';
  if (normalized.includes('antigravity')) return 'antigravity';
  if (normalized.includes('codex') || normalized.includes('openai')) return 'codex';
  if (normalized.includes('gemini')) return 'gemini';
  return undefined;
}

/** Classifies a T3 provider instance into its brand icon or fallback letter badge. */
export function resolveAgentIcon(info: AgentIconInfo): ResolvedAgentIcon {
  const brand = matchBrand(info.driver) ?? matchBrand(info.provider);
  if (brand) return { brand };
  return {
    brand: 'custom',
    letter: extractBadgeLetter(info.displayName, info.provider),
  };
}

function createGradientSvg(
  doc: Document,
  pathData: string,
  coords: { x1: string; y1: string; x2: string; y2: string },
  stops: ReadonlyArray<{ offset: string; color: string }>,
): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 't3c-agent-svg');

  const gradId = `t3c-agent-grad-${++gradientSeq}`;
  const defs = doc.createElementNS(SVG_NS, 'defs');
  const grad = doc.createElementNS(SVG_NS, 'linearGradient');
  grad.setAttribute('id', gradId);
  grad.setAttribute('x1', coords.x1);
  grad.setAttribute('y1', coords.y1);
  grad.setAttribute('x2', coords.x2);
  grad.setAttribute('y2', coords.y2);
  grad.setAttribute('gradientUnits', 'userSpaceOnUse');
  for (const stop of stops) {
    const stopEl = doc.createElementNS(SVG_NS, 'stop');
    stopEl.setAttribute('offset', stop.offset);
    stopEl.setAttribute('stop-color', stop.color);
    grad.appendChild(stopEl);
  }
  defs.appendChild(grad);
  svg.appendChild(defs);

  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', pathData);
  path.setAttribute('fill', `url(#${gradId})`);
  svg.appendChild(path);
  return svg;
}

function createSolidSvg(doc: Document, pathData: string, fill: string): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', fill);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 't3c-agent-svg');

  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', pathData);
  svg.appendChild(path);
  return svg;
}

/**
 * Renders a brand-colored Agent icon (matching T3 Code) or a clean uppercase letter badge
 * into the target container using safe DOM APIs (no innerHTML).
 */
export function renderAgentIcon(container: HTMLElement, info: AgentIconInfo): ResolvedAgentIcon {
  const resolved = resolveAgentIcon(info);
  container.empty();
  container.removeAttribute('data-icon');
  container.setAttribute('data-agent-brand', resolved.brand);

  const doc = container.ownerDocument;
  if (resolved.brand === 'codex') {
    container.appendChild(createSolidSvg(doc, OPENAI_PATH, 'currentColor'));
  } else if (resolved.brand === 'claude') {
    container.appendChild(createSolidSvg(doc, CLAUDE_PATH, '#D97757'));
  } else if (resolved.brand === 'antigravity') {
    container.appendChild(createGradientSvg(
      doc,
      ANTIGRAVITY_PATH,
      { x1: '3', y1: '20', x2: '21', y2: '5' },
      [
        { offset: '0%', color: '#3B82F6' },
        { offset: '35%', color: '#22C55E' },
        { offset: '68%', color: '#F59E0B' },
        { offset: '100%', color: '#EF4444' },
      ],
    ));
  } else if (resolved.brand === 'gemini') {
    container.appendChild(createGradientSvg(
      doc,
      GEMINI_PATH,
      { x1: '4', y1: '4', x2: '20', y2: '20' },
      [
        { offset: '0%', color: '#4285F4' },
        { offset: '100%', color: '#9B72CB' },
      ],
    ));
  } else {
    container.createSpan({
      cls: 't3c-agent-letter',
      text: resolved.letter ?? 'A',
      attr: { 'aria-hidden': 'true' },
    });
  }
  return resolved;
}
