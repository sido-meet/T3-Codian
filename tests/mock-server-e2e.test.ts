import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { T3AuthManager } from '../src/t3/auth';
import { T3BackendManager } from '../src/t3/backend-manager';
import { RpcBackend } from '../src/t3/rpc-backend';
import { T3Store } from '../src/t3/store';

interface WsClientConn {
  socket: Duplex;
  sendFrame(opcode: number, payload: Buffer): void;
  sendJson(value: unknown): void;
  destroy(): void;
}

function encodeWsFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function createHeadlessMockT3Server(workspaceRoot: string) {
  const sockets = new Set<Duplex>();
  const wsConns = new Set<WsClientConn>();
  const issuedTickets = new Set<string>();
  const httpLog: string[] = [];
  const wsRequests: Array<{ connId: number; tag: string; payload: Record<string, unknown> }> = [];
  const ackedRequestIds: string[] = [];
  const threadSubRequests: Array<Record<string, unknown>> = [];
  const shellSubRequests: Array<Record<string, unknown>> = [];

  let ticketSeq = 0;
  let globalSeq = 100;
  let eventSeq = 0;
  let activeThreadStream: { conn: WsClientConn; requestId: string; threadId: string } | undefined;

  const threads = new Map<string, {
    id: string;
    title: string;
    status: string;
    messages: Array<{ id: string; role: 'user' | 'assistant'; text: string; streaming: boolean }>;
    runs: Array<{ id: string; status: string }>;
    events: Array<{ sequence: number; event: { id: string; type: string; payload: Record<string, unknown> } }>;
  }>();

  let streamMode: '10-chunks' | 'interruptible' = '10-chunks';
  let activeRunId = '';

  const readJsonBody = (req: IncomingMessage): Promise<void> => new Promise(resolve => {
    req.resume();
    req.once('end', resolve);
  });

  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    httpLog.push(`${req.method} ${url.pathname}${url.search}`);

    if (url.pathname === '/.well-known/t3/environment') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        environmentId: 'env-mock-e2e',
        serverVersion: '0.1.13-mock-e2e',
        orchestrationProtocolVersion: 2,
        capabilities: { threadStop: true, modelCatalogRefresh: true },
      }));
      return;
    }

    if (url.pathname === '/api/auth/session') {
      const auth = req.headers.authorization;
      if (auth !== 'Bearer e2e-session-token') {
        res.writeHead(401).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ authenticated: true, scopes: ['orchestration:read', 'orchestration:operate'] }));
      return;
    }

    if (url.pathname === '/api/auth/websocket-ticket/rpc' && req.method === 'POST') {
      await readJsonBody(req);
      if (req.headers.authorization !== 'Bearer e2e-session-token') {
        res.writeHead(401).end();
        return;
      }
      const ticket = `wst-e2e-${++ticketSeq}`;
      issuedTickets.add(ticket);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ticket }));
      return;
    }

    if (url.pathname === '/api/orchestration/shell') {
      const resumeFrom = Number(url.searchParams.get('resumeFrom'));
      res.writeHead(200, { 'content-type': 'application/json' });
      if (Number.isFinite(resumeFrom) && resumeFrom > 0 && resumeFrom <= globalSeq) {
        res.end(JSON.stringify({ resumable: true }));
        return;
      }
      res.end(JSON.stringify({
        snapshotSequence: globalSeq,
        projects: [{ id: 'proj-e2e', title: 'E2E Sandbox', workspaceRoot }],
        threads: [...threads.values()].map(t => ({
          id: t.id,
          projectId: 'proj-e2e',
          title: t.title,
          status: t.status,
          runtimeMode: 'approval-required',
        })),
      }));
      return;
    }

    res.writeHead(404).end();
  });

  let nextConnId = 0;
  server.on('connection', sock => {
    sockets.add(sock);
    sock.once('close', () => sockets.delete(sock));
  });

  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const ticket = url.searchParams.get('wsTicket') ?? '';
    const proto = url.searchParams.get('orchestrationProtocol');
    const wsKey = req.headers['sec-websocket-key'];
    if (url.pathname !== '/ws' || proto !== '2' || !issuedTickets.has(ticket) || typeof wsKey !== 'string') {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }
    issuedTickets.delete(ticket);

    const accept = createHash('sha1')
      .update(`${wsKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n'));

    const connId = ++nextConnId;
    const conn: WsClientConn = {
      socket,
      sendFrame: (opcode, payload) => {
        if (!socket.destroyed) socket.write(encodeWsFrame(opcode, payload));
      },
      sendJson: value => {
        if (!socket.destroyed) socket.write(encodeWsFrame(0x1, Buffer.from(JSON.stringify(value), 'utf8')));
      },
      destroy: () => {
        if (!socket.destroyed) socket.destroy();
      },
    };
    wsConns.add(conn);
    socket.once('close', () => wsConns.delete(conn));

    let buf = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const b0 = buf[0]!;
        const b1 = buf[1]!;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buf.length < offset + 2) return;
          len = buf.readUInt16BE(offset);
          offset += 2;
        } else if (len === 127) {
          if (buf.length < offset + 8) return;
          len = Number(buf.readBigUInt64BE(offset));
          offset += 8;
        }
        const maskLen = masked ? 4 : 0;
        if (buf.length < offset + maskLen + len) return;
        const mask = masked ? buf.subarray(offset, offset + 4) : undefined;
        offset += maskLen;
        const payload = Buffer.from(buf.subarray(offset, offset + len));
        buf = buf.subarray(offset + len);

        if (mask) {
          for (let i = 0; i < payload.length; i++) payload[i] = payload[i]! ^ mask[i % 4]!;
        }
        if (opcode === 0x8) {
          conn.sendFrame(0x8, Buffer.alloc(0));
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          conn.sendFrame(0xA, payload);
          continue;
        }
        if (opcode !== 0x1) continue;

        const frame = JSON.parse(payload.toString('utf8')) as Record<string, unknown>;
        if (frame._tag === 'Ping') {
          conn.sendJson({ _tag: 'Pong' });
          continue;
        }
        if (frame._tag === 'Ack' && typeof frame.requestId === 'string') {
          ackedRequestIds.push(frame.requestId);
          continue;
        }
        if (frame._tag !== 'Request') continue;

        const reqId = String(frame.id);
        const tag = String(frame.tag);
        const reqPayload = (frame.payload ?? {}) as Record<string, unknown>;
        wsRequests.push({ connId, tag, payload: reqPayload });

        if (tag === 'server.getConfig') {
          conn.sendJson({
            _tag: 'Exit',
            requestId: reqId,
            exit: {
              _tag: 'Success',
              value: {
                providers: [{
                  instanceId: 'codex',
                  driver: 'codex',
                  displayName: 'Codex',
                  enabled: true,
                  installed: true,
                  status: 'ready',
                  reportsContextWindow: true,
                  supportedRuntimeModes: ['approval-required'],
                  showInteractionModeToggle: true,
                  models: [{ slug: 'gpt-5', name: 'GPT 5', isDefault: true }],
                  usageLimits: { unavailable: { reason: 'unsupported' }, windows: [] },
                }],
              },
            },
          });
        } else if (tag === 'orchestration.subscribeShell') {
          shellSubRequests.push(reqPayload);
          conn.sendJson({
            _tag: 'Chunk',
            requestId: reqId,
            values: [{
              kind: 'snapshot',
              snapshot: {
                snapshotSequence: globalSeq,
                projects: [{ id: 'proj-e2e', title: 'E2E Sandbox', workspaceRoot }],
                threads: [...threads.values()].map(t => ({
                  id: t.id,
                  projectId: 'proj-e2e',
                  title: t.title,
                  status: t.status,
                  runtimeMode: 'approval-required',
                })),
              },
            }],
          });
        } else if (tag === 'subscribeServerConfig') {
          conn.sendJson({
            _tag: 'Chunk',
            requestId: reqId,
            values: [],
          });
        } else if (tag === 'orchestration.subscribeThread') {
          threadSubRequests.push(reqPayload);
          const tid = String(reqPayload.threadId);
          const afterSeq = typeof reqPayload.afterSequence === 'number' ? reqPayload.afterSequence : 0;
          const th = threads.get(tid) ?? {
            id: tid,
            title: 'Mock Thread',
            status: 'idle',
            messages: [],
            runs: [],
            events: [],
          };
          threads.set(tid, th);
          activeThreadStream = { conn, requestId: reqId, threadId: tid };

          if (afterSeq > 0) {
            const missed = th.events
              .filter(item => item.sequence > afterSeq)
              .map(item => ({ kind: 'event', sequence: item.sequence, event: item.event }));
            conn.sendJson({
              _tag: 'Chunk',
              requestId: reqId,
              values: [...missed, { kind: 'synchronized' }],
            });
          } else {
            conn.sendJson({
              _tag: 'Chunk',
              requestId: reqId,
              values: [
                {
                  kind: 'snapshot',
                  snapshotSequence: globalSeq,
                  projection: {
                    thread: { id: th.id, title: th.title, status: th.status, runtimeMode: 'approval-required' },
                    messages: th.messages,
                    turnItems: [],
                    runtimeRequests: [],
                    runs: th.runs,
                  },
                },
                { kind: 'synchronized' },
              ],
            });
          }
        } else if (tag === 'orchestration.dispatchCommand') {
          const cmdType = String(reqPayload.type);
          const tid = String(reqPayload.threadId);
          globalSeq++;
          conn.sendJson({ _tag: 'Exit', requestId: reqId, exit: { _tag: 'Success', value: { sequence: globalSeq } } });

          if (cmdType === 'thread.create') {
            threads.set(tid, {
              id: tid,
              title: String(reqPayload.title ?? 'Mock Thread'),
              status: 'idle',
              messages: [],
              runs: [],
              events: [],
            });
          } else if (cmdType === 'message.dispatch') {
            const th = threads.get(tid)!;
            const userMsg = {
              id: String(reqPayload.messageId),
              role: 'user' as const,
              text: String(reqPayload.text ?? ''),
              streaming: false,
            };
            th.messages.push(userMsg);
            th.status = 'running';
            activeRunId = `run-${++eventSeq}`;
            th.runs.push({ id: activeRunId, status: 'running' });

            const pushThreadEvent = (type: string, evPayload: Record<string, unknown>) => {
              globalSeq++;
              const entry = {
                sequence: globalSeq,
                event: { id: `ev-${++eventSeq}`, type, payload: evPayload },
              };
              th.events.push(entry);
              if (activeThreadStream && activeThreadStream.threadId === tid) {
                activeThreadStream.conn.sendJson({
                  _tag: 'Chunk',
                  requestId: activeThreadStream.requestId,
                  values: [{ kind: 'event', sequence: entry.sequence, event: entry.event }],
                });
              }
            };

            pushThreadEvent('message.created', userMsg);
            pushThreadEvent('run.created', { id: activeRunId, userMessageId: userMsg.id, status: 'running' });

            if (streamMode === '10-chunks') {
              const asstId = `asst-${eventSeq}`;
              let accText = '';
              for (let i = 1; i <= 10; i++) {
                const piece = `[${i}]`;
                accText += piece;
                setTimeout(() => {
                  pushThreadEvent('turn-item.updated', {
                    id: `ti-${asstId}`,
                    type: 'assistant_message',
                    messageId: asstId,
                    runId: activeRunId,
                    text: accText,
                    streaming: true,
                  });
                  if (i === 10) {
                    const finalMsg = { id: asstId, role: 'assistant' as const, text: accText, streaming: false };
                    th.messages.push(finalMsg);
                    th.status = 'completed';
                    pushThreadEvent('message.updated', finalMsg);
                    pushThreadEvent('run.updated', { id: activeRunId, status: 'completed' });
                  }
                }, i * 5);
              }
            } else {
              const asstId = `asst-int-${eventSeq}`;
              setTimeout(() => {
                pushThreadEvent('turn-item.updated', {
                  id: `ti-${asstId}`,
                  type: 'assistant_message',
                  messageId: asstId,
                  runId: activeRunId,
                  text: 'Partial before stop...',
                  streaming: true,
                });
              }, 5);
            }
          } else if (cmdType === 'thread.stop' || cmdType === 'run.interrupt') {
            const th = threads.get(tid)!;
            th.status = 'interrupted';
            globalSeq++;
            const entry = {
              sequence: globalSeq,
              event: {
                id: `ev-${++eventSeq}`,
                type: 'run.updated',
                payload: { id: activeRunId, status: 'interrupted' },
              },
            };
            th.events.push(entry);
            if (activeThreadStream && activeThreadStream.threadId === tid) {
              activeThreadStream.conn.sendJson({
                _tag: 'Chunk',
                requestId: activeThreadStream.requestId,
                values: [{ kind: 'event', sequence: entry.sequence, event: entry.event }],
              });
            }
          }
        }
      }
    });
  });

  return {
    async start(): Promise<string> {
      await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Expected ephemeral TCP port');
      return `http://127.0.0.1:${addr.port}`;
    },
    setStreamMode(mode: '10-chunks' | 'interruptible') {
      streamMode = mode;
    },
    forceDropLatestConnection() {
      const latest = [...wsConns].at(-1);
      latest?.destroy();
    },
    pushPostDisconnectMessage(threadId: string, text: string) {
      const th = threads.get(threadId);
      if (!th) throw new Error(`Missing thread ${threadId}`);
      globalSeq++;
      const msg = { id: `msg-missed-${globalSeq}`, role: 'assistant' as const, text, streaming: false };
      th.messages.push(msg);
      th.events.push({
        sequence: globalSeq,
        event: { id: `ev-${++eventSeq}`, type: 'message.created', payload: msg },
      });
    },
    getLogs: () => ({ httpLog, wsRequests, ackedRequestIds, threadSubRequests, shellSubRequests }),
    async stop(): Promise<void> {
      for (const conn of [...wsConns]) conn.destroy();
      for (const sock of [...sockets]) sock.destroy();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}

describe('Headless loopback HTTP/WS Mock Server E2E (#12)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()?.();
    }
    vi.restoreAllMocks();
  });

  it('completes handshake, 10-chunk incremental streaming, mid-turn stop, and forced socket drop reconnect', async () => {
    const workspaceRoot = 'E:\\E2E-Sandbox';
    const mockServer = createHeadlessMockT3Server(workspaceRoot);
    const baseUrl = await mockServer.start();
    cleanups.push(() => mockServer.stop());

    const runCli = vi.fn(async (_exe: string, args: string[]) => {
      if (args.includes('issue')) {
        return JSON.stringify({ token: 'e2e-session-token', sessionId: 'sess-e2e' });
      }
      return '';
    });

    const store = new T3Store();
    const auth = new T3AuthManager({ platform: 'linux', runCli });
    const rpcBackend = new RpcBackend({
      getSettings: () => ({
        cliPath: '/usr/bin/t3',
        provider: 'codex',
        model: 'gpt-5',
        modelPresets: '',
        serverUrl: baseUrl,
      }),
      auth,
      store,
      discoverCliFn: () => '/usr/bin/t3',
      resolveT3HomeFn: () => '/tmp/.t3',
      realpathFn: async p => p,
      randomFn: () => 0,
    });
    const manager = new T3BackendManager({
      getSettings: () => ({
        cliPath: '/usr/bin/t3',
        provider: 'codex',
        model: 'gpt-5',
        modelPresets: '',
        serverUrl: baseUrl,
        backendPreference: 'auto',
      }),
      store,
      auth,
      rpcBackend,
    });
    cleanups.push(() => manager.dispose());

    // 1. Standard handshake over real fetch + real WebSocket
    const caps = await manager.connect('E:\\Vault', workspaceRoot, '');
    expect(caps.mode).toBe('rpc');
    expect(caps.supportsStreaming).toBe(true);
    expect(caps.supportsStop).toBe(true);
    expect(store.getSnapshot().connectionPhase).toBe('connected-rpc');
    expect(store.getSnapshot().providers[0]?.instanceId).toBe('codex');

    const logsAfterHandshake = mockServer.getLogs();
    expect(logsAfterHandshake.httpLog).toContain('GET /.well-known/t3/environment');
    expect(logsAfterHandshake.httpLog).toContain('GET /api/auth/session');
    expect(logsAfterHandshake.httpLog).toContain('POST /api/auth/websocket-ticket/rpc');

    // 2. 10-frame incremental stitching + Ack frames
    mockServer.setStreamMode('10-chunks');
    const seenTexts: string[] = [];
    let activeThreadId = '';
    const sent1 = await manager.sendMessage({
      projectId: '',
      text: 'Stream 10 frames',
      onThreadReady: async tid => {
        activeThreadId = tid;
        await manager.openThread(tid, ev => {
          if (ev.type === 'thread.detail') {
            const asst = ev.detail.messages.find(m => m.role === 'assistant');
            if (asst) seenTexts.push(asst.text);
          }
        });
      },
    });
    expect(sent1.threadId).toBe(activeThreadId);

    await vi.waitFor(() => {
      const detail = store.getSnapshot().activeThreadDetails.get(activeThreadId);
      expect(detail?.thread.status).toBe('completed');
    });
    const finalDetail = store.getSnapshot().activeThreadDetails.get(activeThreadId)!;
    expect(finalDetail.messages.at(-1)?.text).toBe('[1][2][3][4][5][6][7][8][9][10]');
    expect(seenTexts.length).toBeGreaterThanOrEqual(10);
    expect(mockServer.getLogs().ackedRequestIds.length).toBeGreaterThanOrEqual(10);

    // 3. Mid-stream interrupt (Stop)
    mockServer.setStreamMode('interruptible');
    await manager.sendMessage({
      projectId: '',
      threadId: activeThreadId,
      text: 'Long response to stop',
    });
    await vi.waitFor(() => {
      const detail = store.getSnapshot().activeThreadDetails.get(activeThreadId);
      const asst = detail?.messages.filter(m => m.role === 'assistant').at(-1);
      expect(asst?.text).toBe('Partial before stop...');
    });
    await manager.stopThread(activeThreadId);
    await vi.waitFor(() => {
      const detail = store.getSnapshot().activeThreadDetails.get(activeThreadId);
      expect(detail?.thread.status).toBe('interrupted');
    });
    expect(mockServer.getLogs().wsRequests.some(r => r.tag === 'orchestration.dispatchCommand' && r.payload.type === 'thread.stop')).toBe(true);
    const partialAfterStop = store.getSnapshot().activeThreadDetails.get(activeThreadId)?.messages.filter(m => m.role === 'assistant').at(-1);
    expect(partialAfterStop?.text).toBe('Partial before stop...');
    expect(partialAfterStop?.streaming).toBe(false);

    // 4. Forced disconnect -> reconnecting -> automatic reconnect with afterSequence + missed message recovery
    const seqBeforeDrop = store.getSnapshot().activeThreadDetails.get(activeThreadId)!.lastSequence;
    mockServer.forceDropLatestConnection();
    await vi.waitFor(() => expect(store.getSnapshot().connectionPhase).toBe('reconnecting'));
    mockServer.pushPostDisconnectMessage(activeThreadId, 'Recovered after forced drop');

    await vi.waitFor(() => expect(store.getSnapshot().connectionPhase).toBe('connected-rpc'), { timeout: 4000 });
    await vi.waitFor(() => {
      const msgs = store.getSnapshot().activeThreadDetails.get(activeThreadId)?.messages ?? [];
      expect(msgs.some(m => m.text === 'Recovered after forced drop')).toBe(true);
    });
    const lastSubPayload = mockServer.getLogs().threadSubRequests.at(-1);
    expect(lastSubPayload?.afterSequence).toBe(seqBeforeDrop);
    expect(mockServer.getLogs().httpLog.some(entry => entry.startsWith('GET /api/orchestration/shell?') && entry.includes('resumeFrom='))).toBe(true);
  });
});
