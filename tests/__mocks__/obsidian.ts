import type { PluginManifest, WorkspaceLeaf } from 'obsidian';

export class WorkspaceLeafStub {
  constructor(private readonly workspace: Workspace) {}

  async setViewState(viewState: { type: string }): Promise<void> {
    this.workspace.activatedViewTypes.push(viewState.type);
    this.workspace.leaves.set(viewState.type, this);
  }
}

export class Workspace {
  readonly activatedViewTypes: string[] = [];
  readonly detachedViewTypes: string[] = [];
  readonly revealedLeaves: WorkspaceLeafStub[] = [];
  readonly leaves = new Map<string, WorkspaceLeafStub>();
  rightLeafAvailable = true;
  legacyRevealLeaf = false;

  getLeavesOfType(type: string): WorkspaceLeafStub[] {
    const leaf = this.leaves.get(type);
    return leaf ? [leaf] : [];
  }

  revealLeaf(leaf: WorkspaceLeafStub): Promise<void> | void {
    this.revealedLeaves.push(leaf);
    if (!this.legacyRevealLeaf) return Promise.resolve();
  }

  getRightLeaf(_split: boolean): WorkspaceLeafStub | null {
    return this.rightLeafAvailable ? new WorkspaceLeafStub(this) : null;
  }

  detachLeavesOfType(type: string): void {
    this.detachedViewTypes.push(type);
  }
}

export class App {
  workspace = new Workspace();
}

export class Component {
  readonly children: Component[] = [];
  unloaded = false;

  load(): void {
    this.unloaded = false;
  }

  unload(): void {
    this.unloaded = true;
    for (const child of [...this.children]) child.unload();
    this.children.length = 0;
  }

  addChild<T extends Component>(child: T): T {
    if (!this.children.includes(child)) this.children.push(child);
    return child;
  }

  removeChild<T extends Component>(child: T): T {
    const idx = this.children.indexOf(child);
    if (idx >= 0) this.children.splice(idx, 1);
    return child;
  }
}

export class ItemView extends Component {
  readonly titleEl = { setText(): void {} };

  constructor(public leaf: WorkspaceLeaf) {
    super();
  }
}

export class Modal {
  readonly contentEl: HTMLElement;
  readonly titleEl: { setText(text: string): void };

  constructor(public app: App) {
    const doc = (globalThis as unknown as { document?: Document }).document;
    this.contentEl = doc?.createElement('div') ?? ({ empty() {}, addClass() {} } as unknown as HTMLElement);
    this.titleEl = { setText: () => undefined };
  }

  open(): void {
    this.onOpen();
  }

  close(): void {
    this.onClose();
  }

  onOpen(): void {}
  onClose(): void {}
}

export const MarkdownRenderer = {
  async render(_app: App, markdown: string, el: HTMLElement, _sourcePath: string, _component: Component): Promise<void> {
    const doc = el.ownerDocument;
    if (!doc) return;
    const pre = doc.createElement('div');
    pre.className = 't3c-mock-rendered';
    // Lightweight mock reflecting lines, headings, links, and raw HTML for security unit tests.
    for (const line of markdown.split(/\r?\n/)) {
      const heading = line.match(/^(#{1,3})\s+(.+)$/);
      if (heading) {
        const h = doc.createElement(`h${heading[1].length}`);
        h.textContent = heading[2];
        pre.appendChild(h);
        continue;
      }
      const listItem = line.match(/^\s*[-*+]\s+(.+)$/);
      if (listItem) {
        const list = doc.createElement('ul');
        const item = doc.createElement('li');
        item.textContent = listItem[1];
        list.appendChild(item);
        pre.appendChild(list);
        continue;
      }
      const p = doc.createElement('p');
      p.textContent = line;
      pre.appendChild(p);
    }
    el.appendChild(pre);
  },
};

export class Plugin {
  readonly registeredViews: { type: string; factory: unknown }[] = [];
  readonly ribbonIcons: { icon: string; title: string; callback: () => void }[] = [];
  readonly commands: unknown[] = [];
  readonly settingsTabs: unknown[] = [];
  readonly registeredIntervals: number[] = [];
  readonly registeredEvents: unknown[] = [];
  readonly registeredCallbacks: (() => unknown)[] = [];

  constructor(public app: App, public manifest: PluginManifest) {}

  async loadData(): Promise<unknown> {
    return null;
  }

  async saveData(data: unknown): Promise<void> {
    void data;
  }

  registerView(type: string, factory: unknown): void {
    this.registeredViews.push({ type, factory });
  }

  addRibbonIcon(icon: string, title: string, callback: () => void): unknown {
    const ribbonIcon = { icon, title, callback };
    this.ribbonIcons.push(ribbonIcon);
    return ribbonIcon;
  }

  addCommand(command: unknown): unknown {
    this.commands.push(command);
    return command;
  }

  addSettingTab(tab: unknown): void {
    this.settingsTabs.push(tab);
  }

  register(callback: () => unknown): void {
    this.registeredCallbacks.push(callback);
  }

  registerEvent(eventRef: unknown): void {
    this.registeredEvents.push(eventRef);
  }

  registerDomEvent(): void {}

  registerInterval(id: number): number {
    this.registeredIntervals.push(id);
    return id;
  }

  async onload(): Promise<void> {}

  onunload(): void {
    this.registeredIntervals.length = 0;
    this.registeredEvents.length = 0;
    this.registeredCallbacks.length = 0;
  }
}

export class PluginSettingTab {
  containerEl: HTMLElement = { empty: () => undefined } as unknown as HTMLElement;
  constructor(public app: App, public plugin: Plugin) {}
}

export interface MockSettingRecord {
  name: string;
  desc: string;
  textInputs: Array<{
    inputEl: { type: string };
    placeholder: string;
    value: string;
    triggerChange: (v: string) => void;
  }>;
  dropdowns: Array<{
    value: string;
    options: Array<{ key: string; label: string }>;
    triggerChange: (v: string) => void;
  }>;
  toggles: Array<{
    value: boolean;
    triggerChange: (v: boolean) => void;
  }>;
  buttons: Array<{
    text: string;
    disabled: boolean;
    triggerClick: () => Promise<void> | void;
  }>;
}

export class Setting {
  static records: MockSettingRecord[] = [];
  private readonly rec: MockSettingRecord = {
    name: '',
    desc: '',
    textInputs: [],
    dropdowns: [],
    toggles: [],
    buttons: [],
  };

  constructor(public containerEl: HTMLElement) {
    Setting.records.push(this.rec);
  }
  setName(name: string): this { this.rec.name = name; return this; }
  setDesc(desc: string): this { this.rec.desc = desc; return this; }
  addText(cb: (comp: { inputEl: HTMLInputElement; setValue(v: string): unknown; setPlaceholder(p: string): unknown; onChange(fn: (v: string) => void): unknown }) => void): this {
    let onChangeFn: ((v: string) => void) | undefined;
    const entry = {
      inputEl: { type: 'text' },
      placeholder: '',
      value: '',
      triggerChange: (v: string) => {
        entry.value = v;
        onChangeFn?.(v);
      },
    };
    this.rec.textInputs.push(entry);
    const comp = {
      inputEl: entry.inputEl as unknown as HTMLInputElement,
      setValue(v: string) { entry.value = v; return comp; },
      setPlaceholder(p: string) { entry.placeholder = p; return comp; },
      onChange(fn: (v: string) => void) { onChangeFn = fn; return comp; },
    };
    cb(comp);
    return this;
  }
  addTextArea(cb: (comp: { setValue(v: string): unknown; onChange(fn: (v: string) => void): unknown }) => void): this {
    const comp = { setValue() { return comp; }, onChange() { return comp; } };
    cb(comp);
    return this;
  }
  addToggle(cb: (comp: { setValue(v: boolean): unknown; onChange(fn: (v: boolean) => void): unknown }) => void): this {
    let onChangeFn: ((v: boolean) => void) | undefined;
    const entry = {
      value: false,
      triggerChange: (v: boolean) => {
        entry.value = v;
        onChangeFn?.(v);
      },
    };
    this.rec.toggles.push(entry);
    const comp = {
      setValue(v: boolean) { entry.value = v; return comp; },
      onChange(fn: (v: boolean) => void) { onChangeFn = fn; return comp; },
    };
    cb(comp);
    return this;
  }
  addDropdown(cb: (comp: { addOption(k: string, l: string): unknown; setValue(v: string): unknown; onChange(fn: (v: string) => void): unknown }) => void): this {
    let onChangeFn: ((v: string) => void) | undefined;
    const entry = {
      value: '',
      options: [] as Array<{ key: string; label: string }>,
      triggerChange: (v: string) => {
        entry.value = v;
        onChangeFn?.(v);
      },
    };
    this.rec.dropdowns.push(entry);
    const comp = {
      addOption(key: string, label: string) { entry.options.push({ key, label }); return comp; },
      setValue(v: string) { entry.value = v; return comp; },
      onChange(fn: (v: string) => void) { onChangeFn = fn; return comp; },
    };
    cb(comp);
    return this;
  }
  addButton(cb: (comp: { setButtonText(t: string): unknown; setDisabled(d: boolean): unknown; onClick(fn: () => void): unknown }) => void): this {
    let onClickFn: (() => Promise<void> | void) | undefined;
    const entry = {
      text: '',
      disabled: false,
      triggerClick: () => onClickFn?.(),
    };
    this.rec.buttons.push(entry);
    const comp = {
      setButtonText(t: string) { entry.text = t; return comp; },
      setDisabled(d: boolean) { entry.disabled = d; return comp; },
      onClick(fn: () => Promise<void> | void) { onClickFn = fn; return comp; },
    };
    cb(comp);
    return this;
  }
}

export class FileSystemAdapter {
  constructor(private readonly basePath: string) {}
  getBasePath(): string { return this.basePath; }
}

export class MarkdownView {
  file?: { path: string; name: string; basename: string };
  editor = {
    getSelection: () => '',
    getValue: () => '',
    getCursor: () => ({ line: 0, ch: 0 }),
    replaceRange: (_text: string, _pos: unknown) => undefined,
  };
}

export class FuzzySuggestModal<T> {
  constructor(public app: App) {}
  getItems(): T[] { return []; }
  getItemText(_item: T): string { return ''; }
  onChooseItem(_item: T): void {}
  open(): void {}
}

export class Notice {
  static messages: string[] = [];
  constructor(public message: string) {
    Notice.messages.push(message);
  }
}

export const registeredIcons = new Map<string, string>();

export function addIcon(iconId: string, svgContent: string): void {
  registeredIcons.set(iconId, svgContent);
}

export function setIcon(el: HTMLElement, name: string): void {
  el.setAttribute('data-icon', name);
}

export interface MockMenuItem {
  title: string;
  icon?: string;
  disabled?: boolean;
  click: () => void;
}

export class Menu {
  static instances: Menu[] = [];
  readonly items: Array<MockMenuItem | { separator: true }> = [];
  shownAt?: unknown;
  private onHidden?: () => void;

  constructor() {
    Menu.instances.push(this);
  }

  addItem(callback: (item: {
    setTitle(title: string): unknown;
    setIcon(icon: string): unknown;
    setDisabled(disabled: boolean): unknown;
    onClick(callback: () => void): unknown;
  }) => void): this {
    const entry: MockMenuItem = { title: '', click: () => undefined };
    const item = {
      setTitle: (title: string) => { entry.title = title; return item; },
      setIcon: (icon: string) => { entry.icon = icon; return item; },
      setDisabled: (disabled: boolean) => { entry.disabled = disabled; return item; },
      onClick: (callback: () => void) => { entry.click = callback; return item; },
    };
    callback(item);
    this.items.push(entry);
    return this;
  }

  addSeparator(): this {
    this.items.push({ separator: true });
    return this;
  }

  showAtMouseEvent(event: unknown): this {
    this.shownAt = event;
    return this;
  }

  showAtPosition(position: unknown): this {
    this.shownAt = position;
    return this;
  }

  onHide(callback: () => void): void {
    this.onHidden = callback;
  }

  hide(): this {
    this.onHidden?.();
    return this;
  }
}
