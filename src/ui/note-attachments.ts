import {
  composeContextMessage,
  CONTEXT_BUDGET_CHARS,
  type ContextSource,
} from '../context/context-pack';

interface AttachedNote {
  path: string;
  text: string;
}

/** Backwards-compatible attachment helper using the shared Context Pack budget. */
export function composeAttachments(prompt: string, notes: AttachedNote[]): string {
  if (notes.length === 0) return prompt;
  const sources: ContextSource[] = notes.map(note => ({
    ref: { kind: 'attachment', path: note.path },
    content: note.text,
    retrievalReason: ['explicit-attachment'],
    trust: 'vault',
  }));
  return composeContextMessage(prompt, sources, {
    mode: 'explicit',
    budget: CONTEXT_BUDGET_CHARS,
  }).text;
}
