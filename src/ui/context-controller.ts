import type { App, MarkdownView } from 'obsidian';
import { buildContextPack, type BuildContextPackInput, type ContextPack, type ContextSource } from '../context/context-pack';
import { isMarkdownFile, relatedContextSources } from '../context/obsidian-index';
import type { SessionTabState } from './session-state';

export type ContextInvalidationReason = 'current-file-changed' | 'selection-changed' | 'related-changed'
  | 'attachment-changed' | 'draft-changed' | 'mode-changed' | 'thread-changed';

export interface NoteSource {
  path?: string;
  selection?: { text: string; key: string; anchor: string };
}

/** Owned by one tab. Source revisions and competing builds have independent lifetimes. */
export interface ContextController {
  contextPack?: ContextPack;
  contextBuildSeq: number;
  contextBuildId: number;
  contextDirty: boolean;
  contextInvalidation?: ContextInvalidationReason;
  ignoredSelection?: string;
  editorSource?: NoteSource;
}

type ContextTab = ContextController & Pick<SessionTabState,
  'knowledgeBinding' | 'notes' | 'anchoredRefs' | 'contextMode' | 'includeCurrentNote' | 'relationDepth' | 'excludedContextPaths'
>;

export function createContextController(): ContextController {
  return { contextBuildSeq: 0, contextBuildId: 0, contextDirty: true };
}

export function invalidateContext(state: ContextController, reason: ContextInvalidationReason): void {
  state.contextBuildSeq++;
  state.contextDirty = true;
  state.contextInvalidation = reason;
  if (reason === 'mode-changed' || reason === 'thread-changed') state.editorSource = undefined;
}

export function noteReference(tab: ContextTab, view?: MarkdownView): NoteSource {
  const path = tab.knowledgeBinding.mode === 'pinned' ? tab.knowledgeBinding.notePath : view?.file?.path;
  const editor = path && view?.file?.path === path ? view.editor : undefined;
  const text = editor?.getSelection() ?? '';
  if (!editor || !text.trim()) {
    tab.ignoredSelection = undefined;
    return { path };
  }
  const from = editor.getCursor('from');
  const to = editor.getCursor('to');
  const first = from.line + 1;
  const last = Math.max(first, to.line + (to.ch === 0 ? 0 : 1));
  const anchor = first === last ? `L${first}` : `L${first}–${last}`;
  const key = JSON.stringify([path, from, to, text]);
  if (key !== tab.ignoredSelection) tab.ignoredSelection = undefined;
  return { path, selection: key === tab.ignoredSelection ? undefined : { text, anchor, key } };
}

function sameSource(before: NoteSource | undefined, after: NoteSource): boolean {
  return before?.path === after.path && before?.selection?.key === after.selection?.key
    && before?.selection?.text === after.selection?.text;
}

export function observeEditor(tab: ContextTab, view?: MarkdownView): boolean {
  if (!tab.includeCurrentNote) return false;
  const next = noteReference(tab, view);
  const previous = tab.editorSource;
  if (sameSource(previous, next)) return false;
  tab.editorSource = next;
  invalidateContext(tab, previous?.path === next.path ? 'selection-changed' : 'current-file-changed');
  return true;
}

export function invalidateFile(tab: ContextTab, current: string | undefined, path: string, oldPath?: string): boolean {
  const matches = (entry: { path: string }) => entry.path === path || entry.path === oldPath;
  if (tab.includeCurrentNote && current && (current === path || current === oldPath)) {
    invalidateContext(tab, 'current-file-changed');
  } else if (tab.notes.some(matches) || tab.anchoredRefs.some(matches)) {
    invalidateContext(tab, 'attachment-changed');
  } else if (tab.contextMode === 'related' && tab.includeCurrentNote && current) {
    // A new backlink or tag can introduce a candidate outside the previous pack.
    invalidateContext(tab, 'related-changed');
  } else {
    return false;
  }
  return true;
}

export function captureContext(tab: ContextTab, view: () => MarkdownView | undefined) {
  const revision = tab.contextBuildSeq;
  const current = () => tab.includeCurrentNote ? noteReference(tab, view()) : {};
  const source = current();
  return {
    source,
    isCurrent: () => revision === tab.contextBuildSeq && sameSource(source, current()),
  };
}

export async function collectContextSources(
  app: App,
  tab: ContextTab,
  { path: activePath, selection }: NoteSource,
): Promise<ContextSource[]> {
  const sources: ContextSource[] = [];
  const seen = new Set<string>();
  const push = (source: ContextSource) => {
    const key = `${source.ref.kind}:${source.ref.path}:${source.ref.anchor ?? ''}`;
    if (!source.ref.path || seen.has(key)) return;
    seen.add(key);
    sources.push(source);
  };

  if (tab.includeCurrentNote && activePath) {
    const missingPin = tab.knowledgeBinding.mode === 'pinned'
      && !isMarkdownFile(app.vault.getAbstractFileByPath(activePath));
    push({
      unavailable: missingPin,
      ref: selection ? { kind: 'selection', path: activePath, anchor: selection.anchor }
        : { kind: 'note', path: activePath },
      content: selection?.text ?? '',
      retrievalReason: missingPin ? ['pinned-note', 'read-error'] : selection ? ['active-selection'] : ['active-note', 'path-only'],
      trust: 'vault',
    });
  }

  for (const ref of tab.anchoredRefs) {
    const file = app.vault.getAbstractFileByPath(ref.path);
    const cache = isMarkdownFile(file) && app.metadataCache?.getFileCache(file);
    const exists = cache && (ref.kind === 'section'
      ? cache.headings?.some(heading => heading.heading === ref.anchor)
      : Object.hasOwn(cache.blocks ?? {}, ref.anchor.replace(/^\^/, '')));
    push({
      ref: { kind: ref.kind, path: ref.path, anchor: ref.anchor },
      content: '',
      retrievalReason: [`explicit-${ref.kind}`, 'path-only'],
      trust: 'vault',
      unavailable: !isMarkdownFile(file) || Boolean(app.metadataCache && !exists),
    });
  }

  for (const file of tab.notes) {
    if (sources.some(source => source.ref.kind === 'note' && source.ref.path === file.path)) continue;
    push({
      ref: { kind: file.path === activePath ? 'note' : 'attachment', path: file.path },
      content: '',
      retrievalReason: ['explicit-attachment', 'path-only'],
      trust: 'vault',
      unavailable: !isMarkdownFile(app.vault.getAbstractFileByPath(file.path)),
    });
  }

  if (tab.contextMode === 'related' && activePath) {
    const explicitPaths = new Set(sources.map(source => source.ref.path));
    const related = await relatedContextSources(
      app,
      activePath,
      tab.relationDepth,
      tab.excludedContextPaths,
      explicitPaths,
    );
    for (const source of related) push(source);
  }

  return sources;
}

type BuildInput = Omit<BuildContextPackInput, 'sources'> & {
  sources: ContextSource[] | Promise<ContextSource[]>;
  isCurrent?: () => boolean;
};

export async function buildContext(
  state: ContextController,
  input: BuildInput,
  buildPack: (options: BuildContextPackInput) => ContextPack | Promise<ContextPack> = buildContextPack,
): Promise<ContextPack | undefined> {
  const revision = state.contextBuildSeq;
  const buildId = ++state.contextBuildId;
  const current = () => state.contextBuildSeq === revision && state.contextBuildId === buildId
    && (input.isCurrent?.() ?? true);
  try {
    const sources = await input.sources;
    if (!current()) return;
    const pack = await buildPack({ ...input, sources });
    if (!current()) return;
    state.contextPack = pack;
    state.contextDirty = false;
    state.contextInvalidation = undefined;
    return pack;
  } catch (error) {
    if (current()) throw error;
  }
}
