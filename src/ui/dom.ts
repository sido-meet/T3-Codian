/** Shared text-only elements use Obsidian's host document, including pop-out windows. */
export function div(parent: HTMLElement, cls: string, text?: string): HTMLDivElement {
  return parent.createDiv({ cls, text });
}

export function span(parent: HTMLElement, cls: string, text?: string): HTMLSpanElement {
  return parent.createSpan({ cls, text });
}

export function setLabel(element: HTMLElement, label: string): void {
  element.setAttribute('aria-label', label);
}
