import { Notice, Plugin } from 'obsidian';
import type { App, PluginManifest, WorkspaceLeaf } from 'obsidian';
import { normalizeSettings } from './settings';
import type { Settings } from './settings';
import { SettingsTab } from './settings-tab';
import { isLoopbackOrigin, parsePairingInput } from './t3/remote';
import ObsidianT3CodeView, { VIEW_TYPE_OBSIDIAN_T3_CODE } from './ui/ObsidianT3CodeView';
import { EditAuditModal } from './ui/edit-audit-modal';
import { sanitizeSessionSnapshot, sanitizeSnapshotMap, type SessionSnapshot } from './ui/session-snapshot';
import {
  recordApprovedOutput,
  sanitizeKnowledgeSessions,
  upsertKnowledgeSession,
  type KnowledgeSessionLink,
  type KnowledgeSessionOutput,
} from './sessions/knowledge-sessions';

export interface EditAuditEntry {
  proposalId: string;
  path: string;
  kind: string;
  approvedAt: string;
  result: 'applied' | 'rejected' | 'failed';
  undoable: boolean;
}

function sanitizeEditAuditLog(raw: unknown): EditAuditEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const row = entry as Record<string, unknown>;
    if (typeof row.proposalId !== 'string' || typeof row.path !== 'string'
      || (row.result !== 'applied' && row.result !== 'rejected' && row.result !== 'failed')) {
      return [];
    }
    return [{
      proposalId: row.proposalId.slice(0, 120),
      path: row.path.slice(0, 500),
      kind: typeof row.kind === 'string' ? row.kind.slice(0, 80) : 'unknown',
      approvedAt: typeof row.approvedAt === 'string' ? row.approvedAt.slice(0, 40) : new Date(0).toISOString(),
      result: row.result,
      undoable: row.undoable === true,
    } satisfies EditAuditEntry];
  }).slice(0, 100);
}

export default class ObsidianT3CodePlugin extends Plugin {
  settings = normalizeSettings(null);
  private sessionSnapshots: Record<string, SessionSnapshot> = {};
  private knowledgeSessions: KnowledgeSessionLink[] = [];
  private editAuditLog: EditAuditEntry[] = [];
  private saving = Promise.resolve();
  private opening?: Promise<WorkspaceLeaf>;
  private unloaded = false;

  private persistData(settings: Settings): Promise<void> {
    return this.saveData({
      ...settings,
      sessionSnapshots: this.sessionSnapshots,
      knowledgeSessions: this.knowledgeSessions,
      editAuditLog: this.editAuditLog,
    });
  }

  private persistKnowledgeData(): Promise<void> {
    const write = this.saving.then(() => this.persistData(this.settings));
    this.saving = write.catch(() => undefined);
    return write;
  }

  async updateSettings(patch: Partial<Settings>): Promise<void> {
    const write = this.saving.then(async () => {
      const settings = normalizeSettings({ ...this.settings, ...patch });
      const changedBackend = settings.cliPath !== this.settings.cliPath
        || settings.projectPath !== this.settings.projectPath
        || settings.projectId !== this.settings.projectId
        || settings.serverUrl !== this.settings.serverUrl
        || settings.backendPreference !== this.settings.backendPreference;
      const changedModels = settings.provider !== this.settings.provider || settings.model !== this.settings.model ||
        settings.modelPresets !== this.settings.modelPresets;
      const changedSafety = settings.allowVaultNonApproval !== this.settings.allowVaultNonApproval;
      const views = this.app.workspace.getLeavesOfType(VIEW_TYPE_OBSIDIAN_T3_CODE)
        .map(leaf => (leaf as WorkspaceLeaf & { view?: unknown }).view)
        .filter((view): view is ObsidianT3CodeView => view instanceof ObsidianT3CodeView);
      // Capture snapshots under the previous project key before settings change (no queued save here).
      if (changedBackend) {
        const merged = { ...this.sessionSnapshots };
        for (const view of views) {
          const snapshot = view.captureSessionSnapshot();
          if (snapshot) merged[snapshot.key] = snapshot;
        }
        this.sessionSnapshots = sanitizeSnapshotMap(merged);
      }
      await this.persistData(settings);
      this.settings = settings;
      if (changedBackend || changedModels || changedSafety) {
        for (const view of views) {
          if (changedBackend) view.backendChanged();
          else if (changedModels) view.modelsChanged();
          else view.permissionsChanged();
        }
      }
    });
    this.saving = write.catch(() => undefined);
    return write;
  }

  /** Returns the sanitized tab/draft snapshot for a Vault + T3 project key, if any. */
  getSessionSnapshot(key: string): SessionSnapshot | undefined {
    return this.sessionSnapshots[key];
  }

  getKnowledgeSessions(): KnowledgeSessionLink[] {
    return [...this.knowledgeSessions];
  }

  async linkKnowledgeSession(patch: Partial<KnowledgeSessionLink> & { threadId: string }): Promise<void> {
    this.knowledgeSessions = upsertKnowledgeSession(this.knowledgeSessions, patch);
    await this.persistKnowledgeData();
  }

  async recordKnowledgeOutput(threadId: string, path: string, kind: KnowledgeSessionOutput['kind'] = 'note'): Promise<void> {
    this.knowledgeSessions = recordApprovedOutput(this.knowledgeSessions, threadId, path, kind);
    await this.persistKnowledgeData();
  }

  getEditAuditLog(): EditAuditEntry[] {
    return [...this.editAuditLog];
  }

  async appendEditAudit(entry: EditAuditEntry): Promise<void> {
    this.editAuditLog = [entry, ...this.editAuditLog].slice(0, 100);
    await this.persistKnowledgeData();
  }

  /** Validates and persists the tab/draft snapshot together with current plugin settings. */
  async saveSessionSnapshot(key: string, raw: unknown): Promise<void> {
    // The save path keeps the full user draft; only untrusted loads are length-capped.
    const snapshot = sanitizeSessionSnapshot(raw, key, { maxDraftChars: Number.POSITIVE_INFINITY });
    if (!snapshot) return;
    const write = this.saving.then(async () => {
      this.sessionSnapshots = sanitizeSnapshotMap({ ...this.sessionSnapshots, [snapshot.key]: snapshot });
      await this.persistData(this.settings);
    });
    this.saving = write.catch(() => undefined);
    return write;
  }

  constructor(app: App, manifest: PluginManifest) { super(app, manifest); }

  async onload(): Promise<void> {
    const data = await this.loadData() as (Partial<Settings> & {
      sessionSnapshots?: unknown;
      knowledgeSessions?: unknown;
      editAuditLog?: unknown;
    }) | null;
    this.settings = normalizeSettings(data);
    this.sessionSnapshots = sanitizeSnapshotMap(data?.sessionSnapshots);
    this.knowledgeSessions = sanitizeKnowledgeSessions(data?.knowledgeSessions);
    this.editAuditLog = sanitizeEditAuditLog(data?.editAuditLog);
    this.addSettingTab(new SettingsTab(this.app, this));
    this.registerView(VIEW_TYPE_OBSIDIAN_T3_CODE, leaf => new ObsidianT3CodeView(leaf, this));
    this.addRibbonIcon('message-square', 'T3-Codian', () => this.openChatView());
    this.addCommand({
      id: 'open-chat',
      name: '打开聊天面板',
      callback: () => this.openChatView(),
    });
    this.addCommand({
      id: 'insert-history-reply',
      name: '搜索并插入历史回复到当前笔记',
      callback: () => { void this.insertHistoryReplyFromCommand(); },
    });
    this.addCommand({
      id: 'search-sessions',
      name: '搜索会话历史',
      callback: () => { void this.searchSessionsFromCommand(); },
    });
    this.addCommand({
      id: 'view-edit-audit',
      name: '查看知识编辑审计记录',
      callback: () => {
        new EditAuditModal(this.app, this.getEditAuditLog()).open();
      },
    });
  }

  onunload(): void {
    this.unloaded = true;
    super.onunload();
  }

  private findChatView(): ObsidianT3CodeView | undefined {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE_OBSIDIAN_T3_CODE)
      .map(leaf => (leaf as WorkspaceLeaf & { view?: unknown }).view)
      .find((candidate): candidate is ObsidianT3CodeView => candidate instanceof ObsidianT3CodeView);
  }

  async pairWithCode(input: string): Promise<{ mode: 'rpc' | 'cli'; fallbackReason?: string }> {
    const view = this.findChatView();
    if (!view) {
      throw new Error('请先在右侧栏打开 T3-Codian 面板后再执行配对连接。');
    }
    const parsed = parsePairingInput(input);
    return view.pairWithCode(parsed.code, parsed.origin);
  }

  /**
   * Persists the server origin extracted from a pairing URL without resetting
   * the chat view; remote origins also switch the backend preference to RPC.
   */
  async adoptPairedServer(origin: string): Promise<void> {
    const serverUrl = origin.trim();
    const remote = !isLoopbackOrigin(serverUrl);
    const next = normalizeSettings({
      ...this.settings,
      serverUrl,
      backendPreference: remote ? 'auto' : this.settings.backendPreference,
    });
    if (next.serverUrl === this.settings.serverUrl && next.backendPreference === this.settings.backendPreference) return;
    const write = this.saving.then(async () => {
      await this.persistData(next);
      this.settings = next;
    });
    this.saving = write.catch(() => undefined);
    await write;
  }

  async searchSessionsFromCommand(): Promise<void> {
    const view = await this.openChatView();
    if (!view) return;
    view.openSessionSearch();
  }

  async insertHistoryReplyFromCommand(): Promise<void> {
    const view = await this.openChatView();
    if (!view) return;
    try {
      await view.openHistoryReplyPicker();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : '无法打开历史回复选择器。');
    }
  }

  private async openChatView(): Promise<ObsidianT3CodeView | undefined> {
    const workspace = this.app.workspace;
    if (!this.opening) {
      const existing = workspace.getLeavesOfType(VIEW_TYPE_OBSIDIAN_T3_CODE)[0];
      if (existing) {
        await Promise.resolve(workspace.revealLeaf(existing)).catch(() => {
          new Notice('无法显示 T3-Codian 侧栏。');
        });
        return this.findChatView();
      }
      const leaf = workspace.getRightLeaf(false);
      if (!leaf) return undefined;
      this.opening = leaf.setViewState({ type: VIEW_TYPE_OBSIDIAN_T3_CODE, active: true })
        .then(() => leaf).finally(() => { this.opening = undefined; });
    }
    try {
      const leaf = await this.opening;
      if (!this.unloaded) await workspace.revealLeaf(leaf);
    } catch {
      new Notice('无法显示 T3-Codian 侧栏。');
      return undefined;
    }
    return this.findChatView();
  }
}
