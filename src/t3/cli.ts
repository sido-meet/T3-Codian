import { win32 } from 'node:path';

export function cliInvocation(executable: string, args: string[], platform = process.platform,
                              commandProcessor = process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe') {
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(executable)) {
    return { executable, args, verbatim: false };
  }
  if (!win32.isAbsolute(executable) || [executable, ...args].some(arg => /["%&|<>^!\r\n]/.test(arg))) {
    throw new Error('T3 CLI 路径或参数包含 Windows 批处理不支持的字符。');
  }
  const quoted = [executable, ...args].map(arg => '"' + arg + '"').join(' ');
  return {
    executable: commandProcessor,
    args: ['/d', '/v:off', '/s', '/c', '"' + quoted + '"'],
    verbatim: true,
  };
}

/** Shared model selection shape used by settings and RPC UI state. */
export interface ModelSelection {
  provider: string;
  model: string;
  option?: string;
}

/** Shared thread projection shape decoded from T3 RPC snapshots. */
export interface CliThread {
  threadId: string;
  title: string;
  projectId?: string;
  status: string;
  providerInstanceId?: string;
  model?: string;
  runtimeMode?: string;
  interactionMode?: string;
  link?: string;
  latestRunId?: string;
  latestRunCompletedAt?: string;
  unread?: boolean;
  settled?: boolean;
  settledAt?: string;
  pinned?: boolean;
  snoozed?: boolean;
  snoozedUntil?: string;
  archived?: boolean;
  tags?: string[];
  parentThreadId?: string;
  relationshipToParent?: string;
  pendingRequestCount?: number;
  /** A null shell summary explicitly clears requests. Older servers omit it. */
  pendingRequestId?: string | null;
  /** A legacy terminal summary closes only this request. */
  closedRequestId?: string;
  createdAt?: string;
  updatedAt?: string;
}
