import type {
  ApprovalResponseInput, BackendEvent, BackendModelSelection, RuntimeRequestItem, SendMessageInput, T3Backend, ThreadAction,
} from './backend';
import type { CliThread } from './cli';
import { RpcTransport, type RpcBackendOptions } from './rpc-transport';
import { RpcSubscriptions } from './rpc-subscriptions';
import { RpcThreadService } from './rpc-thread-service';

export type { RpcBackendOptions, RpcConnectionIdentity, RpcSocketLike } from './rpc-transport';
export { UncertainWriteError } from './rpc-thread-service';

/** Compatibility facade for the plugin, backend manager and RPC integrations. */
export class RpcBackend implements T3Backend {
  readonly mode = 'rpc' as const;
  private readonly transport: RpcTransport;
  private readonly streams: RpcSubscriptions;
  private readonly threads: RpcThreadService;

  constructor(options: RpcBackendOptions) {
    this.transport = new RpcTransport(options);
    this.streams = new RpcSubscriptions(this.transport);
    this.threads = new RpcThreadService(this.transport, this.streams);
  }

  connect(workspace: string, projectId: string) {
    this.streams.configure(workspace, projectId);
    return this.transport.connect(this.streams);
  }

  disconnect() {
    return this.transport.disconnect();
  }

  getConnectionEpoch() {
    return this.transport.epoch;
  }

  getConnectionIdentity() {
    return this.threads.getConnectionIdentity();
  }

  getResolvedProjectWorkspaceRoot() {
    return this.streams.getResolvedProjectWorkspaceRoot();
  }

  getRemoteProjects() {
    return this.streams.getRemoteProjects();
  }

  selectRemoteProject(projectId: string) {
    return this.threads.selectRemoteProject(projectId);
  }

  getProviders(refresh?: boolean, epoch?: number, attempt?: number) {
    return this.streams.getProviders(refresh, epoch, attempt);
  }

  listThreads(projectId: string, epoch?: number) {
    return this.threads.listThreads(projectId, epoch);
  }

  loadOlderThreads(input: { before: string; threadId?: string; limit?: number }) {
    return this.threads.loadOlderThreads(input);
  }

  openThread(threadId: string, onEvent: (event: BackendEvent) => void) {
    return this.streams.openThread(threadId, onEvent);
  }

  getPendingThreadIdForCommand(commandId: string) {
    return this.threads.getPendingThreadIdForCommand(commandId);
  }

  inspectPendingWrite(threadId: string, messageId: string) {
    return this.threads.inspectPendingWrite(threadId, messageId);
  }

  hasMessageOnServer(threadId: string, messageId: string) {
    return this.threads.hasMessageOnServer(threadId, messageId);
  }

  sendMessage(input: SendMessageInput) {
    return this.threads.sendMessage(input);
  }

  stopThread(threadId: string, commandId: string, activeRunId?: string) {
    return this.threads.stopThread(threadId, commandId, activeRunId);
  }

  setModelSelection(threadId: string, commandId: string, selection: BackendModelSelection) {
    return this.threads.setModelSelection(threadId, commandId, selection);
  }

  setRuntimeMode(threadId: string, commandId: string, runtimeMode: string) {
    return this.threads.setRuntimeMode(threadId, commandId, runtimeMode);
  }

  setInteractionMode(threadId: string, commandId: string, mode: 'default' | 'plan') {
    return this.threads.setInteractionMode(threadId, commandId, mode);
  }

  manageThread(thread: CliThread, commandId: string, action: ThreadAction) {
    return this.threads.manageThread(thread, commandId, action);
  }

  setThreadTag(threadId: string, commandId: string, tag: string, tagged: boolean) {
    return this.threads.setThreadTag(threadId, commandId, tag, tagged);
  }

  loadApprovalDiff(request: RuntimeRequestItem) {
    return this.threads.loadApprovalDiff(request);
  }

  respondRuntimeRequest(input: ApprovalResponseInput) {
    return this.threads.respondRuntimeRequest(input);
  }
}
