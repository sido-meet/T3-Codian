import {
  composeContextMessage,
  CONTEXT_BUDGET_CHARS,
  type ContextSource,
} from './context/context-pack';

export interface NoteContext {
  path: string;
  selection: string;
  body: string;
}

/**
 * Backwards-compatible single-note helper. New UI code should build a Context Pack
 * explicitly so the inspector and the wire payload share the same budget.
 */
export function composePrompt(prompt: string, note?: NoteContext): string {
  if (!note) return prompt;
  const selection = note.selection.trim();
  const source: ContextSource = {
    ref: {
      kind: selection ? 'selection' : 'note',
      path: note.path,
      ...(selection ? { anchor: 'selection' } : {}),
    },
    content: selection || note.body,
    retrievalReason: selection ? ['active-selection'] : ['active-note'],
    trust: 'vault',
  };
  return composeContextMessage(prompt, [source], {
    mode: 'active',
    budget: CONTEXT_BUDGET_CHARS,
  }).text;
}
