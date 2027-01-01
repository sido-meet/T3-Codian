import type { CliThread } from './cli';
import type { Message } from './transcript';

export type BackendMode = 'rpc';

export type ThreadAction =
  | { type: 'pin' | 'unpin' | 'unsnooze' | 'settle' | 'unsettle' | 'mark-unread' | 'visit' }
  | { type: 'snooze'; snoozedUntil: string };

export interface ThreadCapabilities {
  threadPinning?: boolean;
  threadSnooze?: boolean;
  threadSettlement?: boolean;
  threadVisitedTracking?: boolean;
}

export function supportsThreadAction(caps: ThreadCapabilities, type: ThreadAction['type']): boolean {
  switch (type) {
    case 'pin':
    case 'unpin': return caps.threadPinning === true;
    case 'snooze':
    case 'unsnooze': return caps.threadSnooze === true;
    case 'settle':
    case 'unsettle': return caps.threadSettlement === true;
    case 'visit':
    case 'mark-unread': return caps.threadVisitedTracking === true;
  }
}

export function threadActionConfirmed(target: CliThread, thread: CliThread | undefined, action: ThreadAction): boolean {
  if (!thread || !target.projectId || thread.projectId !== target.projectId || thread.threadId !== target.threadId) return false;
  if ((action.type === 'settle' || action.type === 'visit' || action.type === 'mark-unread')
    && thread.latestRunId !== target.latestRunId) return false;
  const snoozeConfirmed = (requested: string): boolean => {
    const actual = thread.snoozedUntil ? Date.parse(thread.snoozedUntil) : NaN;
    const expected = Date.parse(requested);
    return thread.snoozed === true
      && Number.isFinite(actual)
      && Number.isFinite(expected)
      && Math.abs(actual - expected) <= 90_000;
  };
  switch (action.type) {
    case 'pin': return thread.pinned === true;
    case 'unpin': return thread.pinned === false;
    case 'snooze': return snoozeConfirmed(action.snoozedUntil);
    case 'unsnooze': return thread.snoozed === false && !thread.snoozedUntil;
    case 'settle': return thread.settled === true;
    case 'unsettle': return thread.settled === false;
    case 'mark-unread':
    case 'visit':
      return thread.latestRunCompletedAt === target.latestRunCompletedAt && thread.unread === (action.type === 'mark-unread');
  }
}

export type ConnectionPhase =
  | 'idle'
  | 'connecting'
  | 'connected-rpc'
  | 'reconnecting'
  | 'disconnected';

export interface BackendCapabilities extends ThreadCapabilities {
  mode: BackendMode;
  supportsLiveCatalog: boolean;
  supportsProviderRefresh: boolean;
  supportsStreaming: boolean;
  supportsStop: boolean;
  supportsMidThreadModelSwitch: boolean;
  supportsRuntimeModeSwitch: boolean;
  supportsInteractionModeSwitch: boolean;
  supportsApprovals: boolean;
  supportsContextUsage: boolean;
  supportsQuotaUsage: boolean;
  supportsOlderSettled?: boolean;
}

export const DISCONNECTED_RPC_CAPABILITIES: BackendCapabilities = {
  mode: 'rpc',
  supportsLiveCatalog: false,
  supportsProviderRefresh: false,
  supportsStreaming: false,
  supportsStop: false,
  supportsMidThreadModelSwitch: false,
  supportsRuntimeModeSwitch: false,
  supportsInteractionModeSwitch: false,
  supportsApprovals: false,
  supportsContextUsage: false,
  supportsQuotaUsage: false,
};

export interface ModelOptionChoice {
  id: string;
  label: string;
  isDefault?: boolean;
}

export interface ModelOptionDescriptor {
  id: string;
  type: 'select' | 'boolean';
  label: string;
  role?: string;
  currentValue?: string | boolean;
  options?: ModelOptionChoice[];
}

export interface ProviderModelDescriptor {
  providerId: string;
  slug: string;
  name: string;
  shortName?: string;
  isDefault?: boolean;
  isLegacy?: boolean;
  reasoningOption?: ModelOptionDescriptor;
  extraOptions: ModelOptionDescriptor[];
}

export interface AccountQuotaWindow {
  id: string;
  kind: 'session' | 'weekly' | 'monthly' | 'other';
  label: string;
  usedPercent: number;
  resetsAt?: string;
  windowDurationMins?: number;
}

export interface AccountQuotaSnapshot {
  status: 'available' | 'unsupported' | 'unknown' | 'loading' | 'error';
  reason?: string;
  checkedAt?: string;
  windows: AccountQuotaWindow[];
}

export interface ProviderDescriptor {
  instanceId: string;
  driver: string;
  displayName: string;
  enabled: boolean;
  installed: boolean;
  status: 'ready' | 'warning' | 'error' | 'disabled';
  reportsContextWindow: boolean;
  supportedRuntimeModes: string[];
  showInteractionModeToggle: boolean;
  models: ProviderModelDescriptor[];
  skills?: ProviderSkillDescriptor[];
  slashCommands?: ProviderSlashCommandDescriptor[];
  workspaceSnapshots?: ProviderWorkspaceSnapshot[];
  toolsExposed?: boolean;
  mcpExposed?: boolean;
  quota: AccountQuotaSnapshot;
}

export interface RemoteProjectDescriptor {
  id: string;
  title: string;
  workspaceRoot: string;
}

export interface ProviderSkillDescriptor {
  name: string;
  description?: string;
  path?: string;
  scope?: string;
  enabled: boolean;
  userInvocable: boolean;
}

export interface ProviderSlashCommandDescriptor {
  name: string;
  description?: string;
  hint?: string;
}

export interface ProviderWorkspaceSnapshot {
  cwd: string;
  checkedAt?: string;
  skillCount: number;
  slashCommandCount: number;
}

export interface TokenUsageTotals {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cacheCreationTokens?: number;
}

export interface TokenUsageBreakdown {
  latestTurn?: TokenUsageTotals & { usageStatus?: string; models?: string[] };
  session?: TokenUsageTotals & { turns?: number };
}

export interface ContextUsageSnapshot {
  status: 'available' | 'unknown';
  usedTokens?: number;
  maxTokens?: number;
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  reasoningOutputTokens?: number;
  percent?: number;
  source?: 'providerTurn' | 'providerThread' | 'compaction' | 'contextTransfer';
  updatedAt?: string;
  usageBreakdown?: TokenUsageBreakdown;
}

export interface TurnItemSummary {
  id: string;
  updatedAt?: string;
  runId?: string;
  nodeId?: string;
  providerThreadId?: string;
  providerTurnId?: string;
  /** Strong provider item identity shared by a tool and its approval node. */
  nativeItemRef?: { driver: string; nativeId: string };
  ordinal?: number;
  type: string;
  title?: string;
  status?: string;
  detail?: string;
  /** Links approval_request turn items to the matching runtime request. */
  requestId?: string;
  /** Expanded reasoning text or tool/command output (already length-capped). */
  body?: string;
}

export interface OlderSettledCount {
  projectId: string;
  count: number;
}

export interface OlderSettledInfo {
  before: string;
  threadId?: string;
  asOfSequence: number;
  counts: OlderSettledCount[];
}

export interface OlderSettledPage {
  snapshotSequence: number;
  threads: CliThread[];
  counts: OlderSettledCount[];
}

export interface RuntimeRequestItem {
  id: string;
  threadId: string;
  runId?: string;
  nodeId?: string;
  providerTurnId?: string;
  kind: string;
  status: string;
  title?: string;
  toolName?: string;
  command?: string;
  detail?: string;
  cwd?: string;
  operation?: 'read' | 'write' | 'network' | 'execute' | 'other';
  risk?: 'low' | 'medium' | 'high';
  turnItemId?: string;
  /** The matched file revision when the wire projection omitted its diff. */
  filePreview?: TurnItemSummary;
  supportsFeedback: boolean;
  decision?: string;
  createdAt?: string;
}

export interface BackendModelSelection {
  instanceId: string;
  model: string;
  options?: Array<{ id: string; value: string | boolean }>;
}

export interface ThreadDetail {
  thread: CliThread;
  messages: Message[];
  turnItems: TurnItemSummary[];
  runtimeRequests: RuntimeRequestItem[];
  contextUsage: ContextUsageSnapshot;
  activeRunId?: string;
  latestRunId?: string;
  runIds: string[];
  lastSequence: number;
  synchronized: boolean;
}

export interface SendMessageInput {
  projectId: string;
  threadId?: string;
  commandId: string;
  messageId: string;
  text: string;
  /** Prompt-derived title for a new thread; never includes Vault context. */
  title?: string;
  modelSelection?: BackendModelSelection;
  runtimeMode?: string;
  interactionMode?: 'default' | 'plan';
  dispatchMode?: MessageDispatchMode;
  deliveryIntent?: 'auto' | 'steer' | 'restart';
  explicitQueue?: boolean;
  expectedRunId?: string;
  onThreadReady?: (threadId: string) => Promise<void> | void;
}

export type MessageDispatchMode =
  | { type: 'start_immediately' }
  | { type: 'queue_after_active' }
  | { type: 'steer_active'; targetRunId: string }
  | { type: 'restart_active'; targetRunId: string }
  | { type: 'defer_start'; workspaceStrategy?: string };

export interface ApprovalResponseInput {
  threadId: string;
  requestId: string;
  commandId: string;
  decision?: 'accept' | 'acceptForSession' | 'acceptAlways' | 'decline' | 'cancel';
  feedback?: string;
  answers?: Record<string, unknown>;
}

export type BackendEvent =
  | { type: 'thread.detail'; detail: ThreadDetail }
  | { type: 'thread.resync-required'; threadId: string }
  | { type: 'error'; message: string };

export interface T3Backend {
  readonly mode: BackendMode;
  connect(projectWorkspacePath: string, projectId: string): Promise<BackendCapabilities>;
  disconnect(): Promise<void>;
  getProviders(refresh?: boolean): Promise<ProviderDescriptor[]>;
  listThreads(projectId: string): Promise<CliThread[]>;
  openThread(threadId: string, onEvent: (event: BackendEvent) => void): Promise<{ unsubscribe: () => void }>;
  sendMessage(input: SendMessageInput): Promise<{ threadId: string; runId?: string; sequence?: number }>;
  stopThread(threadId: string, commandId: string, activeRunId?: string): Promise<void>;
  setModelSelection(threadId: string, commandId: string, selection: BackendModelSelection): Promise<void>;
  setRuntimeMode(threadId: string, commandId: string, runtimeMode: string): Promise<void>;
  setInteractionMode(threadId: string, commandId: string, mode: 'default' | 'plan'): Promise<void>;
  manageThread(thread: CliThread, commandId: string, action: ThreadAction): Promise<void>;
  respondRuntimeRequest(input: ApprovalResponseInput): Promise<void>;
  setThreadTag?(threadId: string, commandId: string, tag: string, tagged: boolean): Promise<void>;
  loadOlderThreads?(input: { before: string; threadId?: string; limit?: number }): Promise<OlderSettledPage>;
}

export type { CliThread, Message };
