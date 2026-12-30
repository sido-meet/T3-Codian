import {
  DISCONNECTED_RPC_CAPABILITIES,
  type BackendCapabilities,
  type BackendModelSelection,
  type ConnectionPhase,
  type ProviderDescriptor,
  type RemoteProjectDescriptor,
  type ThreadDetail,
} from './backend';
import { isCurrentRequest, type RequestToken } from './lifecycle';
import type { CliThread } from './cli';

export interface PendingDispatch {
  commandId: string;
  messageId: string;
  threadId?: string;
  createdNewThread?: boolean;
  projectId: string;
  text: string;
  title?: string;
  runtimeMode?: string;
  modelSelection?: BackendModelSelection;
  interactionMode?: 'default' | 'plan';
  backendOrigin?: string;
  backendEnvironmentId?: string;
  status: 'sending' | 'uncertain';
  createdAt: number;
  token?: RequestToken;
}

export interface StoreOlderSettled {
  before: string;
  threadId?: string;
  asOfSequence: number;
  count: number;
}

export interface T3StoreState {
  connectionPhase: ConnectionPhase;
  connectionError?: string;
  connectionServerVersion?: string;
  connectionProtocolVersion?: number;
  capabilities: BackendCapabilities;
  providers: ProviderDescriptor[];
  remoteProjects: RemoteProjectDescriptor[];
  selectedRemoteProjectId?: string;
  threads: CliThread[];
  activeThreadDetails: ReadonlyMap<string, ThreadDetail>;
  pendingDispatches: ReadonlyMap<string, PendingDispatch>;
  olderSettled?: StoreOlderSettled;
}

export type StoreListener = (state: T3StoreState) => void;

function emptyProjection() {
  return {
    capabilities: { ...DISCONNECTED_RPC_CAPABILITIES },
    connectionServerVersion: undefined,
    connectionProtocolVersion: undefined,
    providers: [],
    remoteProjects: [],
    selectedRemoteProjectId: undefined,
    threads: [],
    activeThreadDetails: new Map<string, ThreadDetail>(),
    olderSettled: undefined,
  };
}

/**
 * Single client-side projection cache holding backend connection state, providers,
 * shell thread list, on-demand open thread details, and in-flight idempotent dispatches.
 */
export class T3Store {
  private readonly listeners = new Set<StoreListener>();
  private state: T3StoreState = {
    connectionPhase: 'idle',
    ...emptyProjection(),
    pendingDispatches: new Map(),
  };

  getSnapshot(): T3StoreState {
    return this.state;
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private commit(patch: Partial<T3StoreState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) {
      listener(this.state);
    }
  }

  setConnection(
    connectionPhase: ConnectionPhase,
    capabilities?: BackendCapabilities,
    connectionError?: string,
    connectionServerVersion?: string,
    connectionProtocolVersion?: number,
  ): void {
    this.commit({
      connectionPhase,
      ...(capabilities ? { capabilities } : {}),
      // Only an automatic reconnect can resume the existing service projections.
      ...(connectionPhase === 'disconnected' || connectionPhase === 'connecting' ? emptyProjection() : {}),
      ...(connectionServerVersion !== undefined ? { connectionServerVersion } : {}),
      ...(connectionProtocolVersion !== undefined ? { connectionProtocolVersion } : {}),
      connectionError,
    });
  }

  setProviders(providers: ProviderDescriptor[]): void {
    this.commit({ providers: [...providers] });
  }

  setRemoteProjects(projects: RemoteProjectDescriptor[], selectedRemoteProjectId?: string): void {
    this.commit({ remoteProjects: [...projects], selectedRemoteProjectId });
  }

  setThreads(threads: CliThread[]): void {
    this.commit({ threads: [...threads] });
  }

  setOlderSettled(olderSettled?: StoreOlderSettled): void {
    this.commit({ olderSettled });
  }

  setThreadDetail(threadId: string, detail: ThreadDetail): void {
    const next = new Map(this.state.activeThreadDetails);
    next.set(threadId, detail);
    this.commit({ activeThreadDetails: next });
  }

  removeThreadDetail(threadId: string): void {
    if (!this.state.activeThreadDetails.has(threadId)) return;
    const next = new Map(this.state.activeThreadDetails);
    next.delete(threadId);
    this.commit({ activeThreadDetails: next });
  }

  upsertPendingDispatch(pending: PendingDispatch): void {
    const next = new Map(this.state.pendingDispatches);
    const previous = next.get(pending.commandId);
    if (
      previous?.token
      && pending.token
      && previous.token.generation > pending.token.generation
    ) {
      return;
    }
    next.set(pending.commandId, pending);
    this.commit({ pendingDispatches: next });
  }

  clearPendingDispatch(commandId: string): void {
    if (!this.state.pendingDispatches.has(commandId)) return;
    const next = new Map(this.state.pendingDispatches);
    next.delete(commandId);
    this.commit({ pendingDispatches: next });
  }

  clearPendingDispatchIfCurrent(token: RequestToken): boolean {
    const pending = this.state.pendingDispatches.get(token.requestId);
    if (!pending?.token || !isCurrentRequest(pending.token, token)) return false;
    const next = new Map(this.state.pendingDispatches);
    next.delete(token.requestId);
    this.commit({ pendingDispatches: next });
    return true;
  }

  reset(clearDispatches = false): void {
    this.commit({
      connectionPhase: 'idle',
      connectionError: undefined,
      ...emptyProjection(),
      ...(clearDispatches ? { pendingDispatches: new Map() } : {}),
    });
  }
}
