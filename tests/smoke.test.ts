import ObsidianT3CodePlugin from '../src/main';
import { MAX_SNAPSHOT_DRAFT_CHARS } from '../src/ui/session-snapshot';
import { App } from 'obsidian';
import { registeredIcons } from './__mocks__/obsidian';
import type { PluginManifest } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';

interface RegisteredView {
  type: string;
  factory: (leaf: unknown) => { getViewType(): string; getDisplayText(): string; getIcon(): string };
}

interface RegisteredCommand {
  id: string;
  name: string;
  hotkeys?: Array<{ modifiers: string[]; key: string }>;
  callback: () => void;
}

const getRegisteredViews = (plugin: ObsidianT3CodePlugin): RegisteredView[] =>
  (plugin as unknown as { registeredViews: RegisteredView[] }).registeredViews;

const getRegisteredCommands = (plugin: ObsidianT3CodePlugin): RegisteredCommand[] =>
  (plugin as unknown as { commands: RegisteredCommand[] }).commands;

const manifest: PluginManifest = {
  id: 't-three-codian',
  name: 'T3-Codian',
  version: '0.1.0',
  minAppVersion: '1.7.2',
  description: 'Chat with local T3 Code agents and reference your notes.',
  author: 'T3-Codian Team',
  isDesktopOnly: true,
};

describe('T3-Codian plugin', () => {
  it('exports a plugin class that can be instantiated', () => {
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);

    expect(plugin.manifest.id).toBe('t-three-codian');
  });

  it('normalizes the RPC server URL without persisting secrets', async () => {
    const { normalizeSettings } = await import('../src/settings');
    expect(normalizeSettings(null)).toMatchObject({
      serverUrl: '',
    });
    expect(normalizeSettings({ serverUrl: ' http://127.0.0.1:3773 ', backendPreference: 'cli' })).toMatchObject({
      serverUrl: 'http://127.0.0.1:3773',
    });
    expect(normalizeSettings({ backendPreference: 'cli' })).not.toHaveProperty('backendPreference');
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);
    await expect(plugin.pairWithCode('abc')).rejects.toThrow('先在右侧栏打开');
  });

  it('completes onload without throwing', async () => {
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);

    await expect(plugin.onload()).resolves.toBeUndefined();
    expect(plugin).toHaveProperty('registeredViews', expect.arrayContaining([
      { type: 'obsidian-t3-code-chat-view', factory: expect.any(Function) },
    ]));
    expect(plugin).toHaveProperty('commands', expect.arrayContaining([
      {
        id: 'open-chat',
        name: '打开聊天面板',
        callback: expect.any(Function),
      },
    ]));
  });

  it('registers a chat view factory that produces the registered view type', async () => {
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);
    await plugin.onload();

    const [registeredView] = getRegisteredViews(plugin);

    expect(registeredView.type).toBe('obsidian-t3-code-chat-view');
    const view = registeredView.factory({});
    expect(view.getViewType()).toBe('obsidian-t3-code-chat-view');
    expect(view.getDisplayText()).toBe('T3-Codian');
    expect(view.getIcon()).toBe('t3-codian');
    expect(registeredIcons.has('t3-codian')).toBe(true);
    expect(plugin).toHaveProperty('ribbonIcons', expect.arrayContaining([
      expect.objectContaining({ icon: 't3-codian', title: 'T3-Codian' }),
    ]));
  });

  it('preserves the host ItemView title element before the sidebar opens', async () => {
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);
    await plugin.onload();

    const [registeredView] = getRegisteredViews(plugin);
    expect(registeredView.factory({})).toHaveProperty('titleEl.setText', expect.any(Function));
  });

  it('opens the chat view in the right sidebar when the command runs', async () => {
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);
    await plugin.onload();

    const [command] = getRegisteredCommands(plugin);

    command.callback();

    expect(plugin.app.workspace).toHaveProperty(
      'activatedViewTypes',
      expect.arrayContaining(['obsidian-t3-code-chat-view']),
    );
  });

  it('keeps the command harmless when no right sidebar leaf is available', async () => {
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);
    await plugin.onload();
    (plugin.app.workspace as unknown as { rightLeafAvailable: boolean }).rightLeafAvailable = false;

    const [command] = getRegisteredCommands(plugin);

    expect(() => command.callback()).not.toThrow();
    expect(plugin.app.workspace).toHaveProperty('activatedViewTypes', []);
  });

  it('releases registered resources on unload without detaching its chat view', async () => {
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);
    await plugin.onload();
    plugin.registerInterval(42);

    expect(() => plugin.onunload()).not.toThrow();

    expect(plugin).toHaveProperty('registeredIntervals', []);
    expect(plugin.app.workspace).toHaveProperty('detachedViewTypes', []);
  });
});

it('reveals the existing chat without creating another sidebar tab', async () => {
  const plugin = new ObsidianT3CodePlugin(new App(), manifest);
  await plugin.onload();
  const [command] = getRegisteredCommands(plugin);
  command.callback();
  command.callback();
  await vi.waitFor(() => expect(plugin.app.workspace).toHaveProperty('revealedLeaves', [expect.any(Object), expect.any(Object)]));
  expect(plugin.app.workspace).toHaveProperty('activatedViewTypes', ['obsidian-t3-code-chat-view']);
  expect(plugin.app.workspace).toHaveProperty('revealedLeaves', [expect.any(Object), expect.any(Object)]);
});

it('reveals an existing chat when older Obsidian returns void', async () => {
  const plugin = new ObsidianT3CodePlugin(new App(), manifest);
  const workspace = plugin.app.workspace as unknown as { legacyRevealLeaf: boolean; revealedLeaves: unknown[] };
  workspace.legacyRevealLeaf = true;
  await plugin.onload();
  const [command] = getRegisteredCommands(plugin);

  command.callback();
  await vi.waitFor(() => expect(workspace.revealedLeaves).toHaveLength(1));
  expect(() => command.callback()).not.toThrow();
  await vi.waitFor(() => expect(workspace.revealedLeaves).toHaveLength(2));
});

describe('T3-Codian session snapshot storage and history reply command', () => {
  it('persists the full live draft across snapshot map updates and backend settings changes', async () => {
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);
    const save = vi.spyOn(plugin, 'saveData').mockResolvedValue(undefined);
    await plugin.onload();
    const key = 'vault::project';
    const draft = 'x'.repeat(MAX_SNAPSHOT_DRAFT_CHARS) + '末尾';
    await plugin.saveSessionSnapshot(key, { version: 1, key, tabs: [{ draft, notePaths: [] }] });
    expect(plugin.getSessionSnapshot(key)?.tabs[0].draft.endsWith('末尾')).toBe(true);
    await plugin.updateSettings({ serverUrl: 'http://127.0.0.1:3773' });
    const saved = save.mock.calls.at(-1)?.[0] as { sessionSnapshots: Record<string, { tabs: { draft: string }[] }> };
    expect(saved.sessionSnapshots[key].tabs[0].draft.length).toBe(draft.length);
  });

  it('restores sanitized snapshots on load and preserves them across settings saves', async () => {
    const { normalizeSettings } = await import('../src/settings');
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);
    vi.spyOn(plugin, 'loadData').mockResolvedValue({
      ...normalizeSettings(null),
      sessionSnapshots: {
        '/vault::proj-1': {
          version: 1,
          key: '/vault::proj-1',
          updatedAt: 100,
          activeIndex: 0,
          pairingCode: 'secret-pair',
          tabs: [{ threadId: 'th-1', draft: 'kept draft', notePaths: ['a.md'], bearerToken: 'tok-secret' }],
        },
      },
    });
    const saveSpy = vi.spyOn(plugin, 'saveData').mockResolvedValue(undefined);
    await plugin.onload();

    expect(plugin.getSessionSnapshot('/vault::proj-1')).toEqual({
      version: 1,
      key: '/vault::proj-1',
      updatedAt: 100,
      activeIndex: 0,
      tabs: [{ threadId: 'th-1', draft: 'kept draft', notePaths: ['a.md'] }],
    });
    expect(JSON.stringify(plugin.getSessionSnapshot('/vault::proj-1'))).not.toContain('secret');

    await plugin.saveSessionSnapshot('/vault::proj-2', {
      version: 1,
      key: '/vault::proj-2',
      updatedAt: 200,
      activeIndex: 0,
      tabs: [{ draft: 'second', notePaths: [] }],
    });
    expect(plugin.getSessionSnapshot('/vault::proj-2')?.tabs[0]?.draft).toBe('second');
    const savedAfterSnapshot = saveSpy.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(Object.keys(savedAfterSnapshot.sessionSnapshots as object).sort()).toEqual(['/vault::proj-1', '/vault::proj-2']);
    expect((savedAfterSnapshot as { cliPath?: unknown }).cliPath).toBe(plugin.settings.cliPath);

    await plugin.updateSettings({ includeNote: true });
    const savedAfterSettings = saveSpy.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(savedAfterSettings.includeNote).toBe(true);
    expect(Object.keys(savedAfterSettings.sessionSnapshots as object).sort()).toEqual(['/vault::proj-1', '/vault::proj-2']);

    const callsBefore = saveSpy.mock.calls.length;
    await plugin.saveSessionSnapshot('/vault::bad', { version: 1, key: '/vault::bad', tabs: [] });
    expect(saveSpy.mock.calls.length).toBe(callsBefore);
    expect(plugin.getSessionSnapshot('/vault::bad')).toBeUndefined();
  });

  it('registers the history reply insert command', async () => {
    const plugin = new ObsidianT3CodePlugin(new App(), manifest);
    await plugin.onload();
    expect(plugin).toHaveProperty('commands', expect.arrayContaining([
      { id: 'insert-history-reply', name: '搜索并插入历史回复到当前笔记', callback: expect.any(Function) },
    ]));
    const insertCommand = getRegisteredCommands(plugin).find(command => command.id === 'insert-history-reply')!;
    expect(() => insertCommand.callback()).not.toThrow();
    const workspace = plugin.app.workspace as unknown as { revealedLeaves: unknown[] };
    await vi.waitFor(() => expect(workspace.revealedLeaves).toHaveLength(1));
  });
});

it('registers the session search command without a default hotkey and opens sidebar search (#39)', async () => {
  const plugin = new ObsidianT3CodePlugin(new App(), manifest);
  await plugin.onload();
  const command = getRegisteredCommands(plugin).find(entry => entry.id === 'search-sessions');
  expect(command).toMatchObject({
    id: 'search-sessions',
    name: '搜索会话历史',
    callback: expect.any(Function),
  });
  expect(command).not.toHaveProperty('hotkeys');
  expect(() => command!.callback()).not.toThrow();
  const workspace = plugin.app.workspace as unknown as { revealedLeaves: unknown[] };
  await vi.waitFor(() => expect(workspace.revealedLeaves).toHaveLength(1));
});

it('flushes view snapshots under the previous project before applying backend settings changes', async () => {
  const plugin = new ObsidianT3CodePlugin(new App(), manifest);
  await plugin.onload();
  const saveSpy = vi.spyOn(plugin, 'saveData').mockResolvedValue(undefined);
  const view = getRegisteredViews(plugin)[0]!.factory({}) as unknown as {
    captureSessionSnapshot: () => unknown;
    backendChanged: () => void;
  };
  const oldSnapshot = {
    version: 1,
    key: '/vault::old-proj',
    updatedAt: 1,
    activeIndex: 0,
    tabs: [{ draft: 'old draft', notePaths: [] }],
  };
  const capture = vi.fn(() => oldSnapshot);
  const backendChanged = vi.fn();
  view.captureSessionSnapshot = capture;
  view.backendChanged = backendChanged;
  const workspace = plugin.app.workspace as unknown as { getLeavesOfType: (type: string) => unknown[] };
  workspace.getLeavesOfType = () => [{ view }];

  await plugin.updateSettings({ serverUrl: 'http://127.0.0.1:3774' });

  expect(capture).toHaveBeenCalledTimes(1);
  expect(backendChanged).toHaveBeenCalledTimes(1);
  expect(plugin.settings.serverUrl).toBe('http://127.0.0.1:3774');
  expect(plugin.getSessionSnapshot('/vault::old-proj')?.tabs[0]?.draft).toBe('old draft');
  const saved = saveSpy.mock.calls.at(-1)?.[0] as Record<string, unknown>;
  expect(Object.keys(saved.sessionSnapshots as object)).toContain('/vault::old-proj');
  expect(saved.serverUrl).toBe('http://127.0.0.1:3774');
});

it('keeps a queued settings change when pairing adopts a server origin', async () => {
  const plugin = new ObsidianT3CodePlugin(new App(), manifest);
  await plugin.onload();
  let releaseSave!: () => void;
  const saveGate = new Promise<void>(resolve => { releaseSave = resolve; });
  const saveSpy = vi.spyOn(plugin, 'saveData').mockImplementation(async () => { await saveGate; });

  const pendingSettings = plugin.updateSettings({ model: 'concurrent-model' });
  const pendingAdopt = plugin.adoptPairedServer('https://host.tailnet.ts.net:8443');
  releaseSave();
  await Promise.all([pendingSettings, pendingAdopt]);

  expect(plugin.settings.model).toBe('concurrent-model');
  expect(plugin.settings.serverUrl).toBe('https://host.tailnet.ts.net:8443');
  expect(saveSpy).toHaveBeenCalled();
});

it('flushes the open view snapshot under the previous server before adopting a paired origin', async () => {
  const plugin = new ObsidianT3CodePlugin(new App(), manifest);
  await plugin.onload();
  const saveSpy = vi.spyOn(plugin, 'saveData').mockResolvedValue(undefined);
  const view = getRegisteredViews(plugin)[0]!.factory({}) as unknown as {
    captureSessionSnapshot: () => unknown;
  };
  const oldSnapshot = {
    version: 1,
    key: '/vault::https://old.example.test/proj',
    updatedAt: 1,
    activeIndex: 0,
    tabs: [{ draft: 'latest local draft', notePaths: [] }],
  };
  const capture = vi.fn(() => oldSnapshot);
  view.captureSessionSnapshot = capture;
  const workspace = plugin.app.workspace as unknown as { getLeavesOfType: (type: string) => unknown[] };
  workspace.getLeavesOfType = () => [{ view }];

  await plugin.adoptPairedServer('https://host.tailnet.ts.net:8443');

  expect(capture).toHaveBeenCalledTimes(1);
  expect(plugin.getSessionSnapshot('/vault::https://old.example.test/proj')?.tabs[0]?.draft).toBe('latest local draft');
  const saved = saveSpy.mock.calls.at(-1)?.[0] as Record<string, unknown>;
  expect(Object.keys(saved.sessionSnapshots as object)).toContain('/vault::https://old.example.test/proj');

  await plugin.adoptPairedServer('https://host.tailnet.ts.net:8443');
  expect(capture).toHaveBeenCalledTimes(1);
});
