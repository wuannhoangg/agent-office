import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { agentCreatedMessage, existingAgentNicknames } from '../src/agentMessages.js';
import { AgentRuntime } from '../src/agentRuntime.js';
import { AgentStateStore } from '../src/agentStateStore.js';
import { createHttpServer } from '../src/httpServer.js';
import { aoProvider } from '../src/providers/hook/ao/ao.js';
import {
  AO_LABEL_MAX_LENGTH,
  AO_SESSION_ID_MAX_LENGTH,
  AO_TOOL_DETAIL_MAX_LENGTH,
} from '../src/providers/hook/ao/constants.js';
import { claudeProvider } from '../src/providers/index.js';
import { removeTempDir } from './helpers/removeTempDir.js';

/** One valid ao wire body with the given overrides. */
function wire(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    v: 1,
    event: 'session_start',
    session_id: 'ses_abc123',
    source: 'opencode',
    label: 'game-coder',
    cwd: 'C:\\Users\\me\\project',
    ...overrides,
  };
}

describe('aoProvider', () => {
  describe('identity', () => {
    it('is a hook provider with id "ao"', () => {
      expect(aoProvider.kind).toBe('hook');
      expect(aoProvider.id).toBe('ao');
      expect(aoProvider.displayName).toBe('Agent Office (generic)');
    });

    it('speaks the same protocol version Claude does', () => {
      expect(aoProvider.protocolVersion).toBe(claudeProvider.protocolVersion);
      expect(aoProvider.protocolVersion).toBe(1);
    });

    it('installs nothing and reports no hooks to install', async () => {
      expect(await aoProvider.areHooksInstalled()).toBe(true);
      await expect(aoProvider.installHooks('http://127.0.0.1:1', 'token')).resolves.toBeUndefined();
      await expect(aoProvider.uninstallHooks()).resolves.toBeUndefined();
    });

    it('is marked as installing nothing so consent is never asked', () => {
      expect(aoProvider.installsHooks).toBe(false);
      expect(aoProvider.adoptsSessionsAnywhere).toBe(true);
    });

    it('states honestly that nothing is installed', () => {
      const { headline, summary, disclosure } = aoProvider.consentDisclosure();
      expect(headline.length).toBeGreaterThan(0);
      expect(summary?.length).toBeGreaterThan(0);
      expect(disclosure).toMatch(/installs no/i);
      expect(disclosure).toMatch(/no CLI settings/i);
    });
  });

  describe('normalizeHookEvent — every row of the mapping table', () => {
    it('session_start → sessionStart with source, cwd, label and where', () => {
      expect(aoProvider.normalizeHookEvent(wire())).toEqual({
        sessionId: 'ses_abc123',
        event: {
          kind: 'sessionStart',
          source: 'opencode',
          cwd: 'C:\\Users\\me\\project',
          label: 'game-coder',
        },
        where: { cwd: 'C:\\Users\\me\\project' },
      });
    });

    it('session_start passes a free-text source through and omits absent fields', () => {
      expect(
        aoProvider
          .normalizeHookEvent(wire({ source: 'my-own-tool', cwd: undefined, label: undefined }))
          ?.event,
      ).toEqual({
        kind: 'sessionStart',
        source: 'my-own-tool',
        cwd: undefined,
      });
    });

    it('session_start keeps the label', () => {
      const result = aoProvider.normalizeHookEvent(wire({ label: 'ao-coder' }));
      expect(result?.event).toEqual({
        kind: 'sessionStart',
        source: 'opencode',
        cwd: 'C:\\Users\\me\\project',
        label: 'ao-coder',
      });
    });

    it('session_start sanitizes control characters, collapses whitespace and trims the label', () => {
      const result = aoProvider.normalizeHookEvent(
        wire({ label: ' \t ao\u0000  coder\u007f \n ' }),
      );
      expect(result?.event).toEqual({
        kind: 'sessionStart',
        source: 'opencode',
        cwd: 'C:\\Users\\me\\project',
        label: 'ao coder',
      });
    });

    it('session_start cuts a label longer than AO_LABEL_MAX_LENGTH', () => {
      const result = aoProvider.normalizeHookEvent(
        wire({ label: 'x'.repeat(AO_LABEL_MAX_LENGTH + 10) }),
      );
      expect(result?.event).toEqual({
        kind: 'sessionStart',
        source: 'opencode',
        cwd: 'C:\\Users\\me\\project',
        label: 'x'.repeat(AO_LABEL_MAX_LENGTH),
      });
    });

    it.each([
      ['number', 42],
      ['null', null],
      ['object', { name: 'ao-coder' }],
      ['boolean', true],
    ])('session_start ignores a non-string label: %s', (_kind, label) => {
      const result = aoProvider.normalizeHookEvent(wire({ label }));
      expect(result?.event).toEqual({
        kind: 'sessionStart',
        source: 'opencode',
        cwd: 'C:\\Users\\me\\project',
      });
      expect(result?.event).not.toHaveProperty('label');
    });

    it('session_start leaves the label unset when empty after sanitizing', () => {
      const result = aoProvider.normalizeHookEvent(wire({ label: ' \u0000\t\n ' }));
      expect(result?.event).not.toHaveProperty('label');
    });

    it('ignores the label on non-session_start events', () => {
      const result = aoProvider.normalizeHookEvent(
        wire({
          event: 'tool_start',
          cwd: undefined,
          label: 'ao-coder',
          tool: { id: 'call_1', name: 'read' },
        }),
      );
      expect(result?.event).toEqual({
        kind: 'toolStart',
        toolId: 'call_1',
        toolName: 'read',
        input: undefined,
      });
      expect(result?.event).not.toHaveProperty('label');
    });

    it('tool_start → toolStart with tool id, name and input', () => {
      const result = aoProvider.normalizeHookEvent(
        wire({
          event: 'tool_start',
          cwd: undefined,
          tool: { id: 'call_1', name: 'read', input: { filePath: 'src/a.ts' } },
        }),
      );
      expect(result).toEqual({
        sessionId: 'ses_abc123',
        event: {
          kind: 'toolStart',
          toolId: 'call_1',
          toolName: 'read',
          input: { filePath: 'src/a.ts' },
        },
      });
      expect(result).not.toHaveProperty('where');
    });

    it('tool_start carries where when the body names a non-empty cwd', () => {
      expect(
        aoProvider.normalizeHookEvent(
          wire({
            event: 'tool_start',
            cwd: '/work/project',
            tool: { id: 'call_1', name: 'bash' },
          }),
        ),
      ).toEqual({
        sessionId: 'ses_abc123',
        event: { kind: 'toolStart', toolId: 'call_1', toolName: 'bash', input: undefined },
        where: { cwd: '/work/project' },
      });
    });

    it('tool_end → toolEnd with the tool id', () => {
      expect(
        aoProvider.normalizeHookEvent(
          wire({ event: 'tool_end', cwd: undefined, tool: { id: 'call_1', name: 'read' } }),
        ),
      ).toEqual({ sessionId: 'ses_abc123', event: { kind: 'toolEnd', toolId: 'call_1' } });
    });

    it('turn_end → turnEnd', () => {
      expect(
        aoProvider.normalizeHookEvent(wire({ event: 'turn_end', cwd: undefined })),
      ).toEqual({ sessionId: 'ses_abc123', event: { kind: 'turnEnd' } });
    });

    it('permission_request → permissionRequest', () => {
      expect(
        aoProvider.normalizeHookEvent(wire({ event: 'permission_request', cwd: undefined })),
      ).toEqual({ sessionId: 'ses_abc123', event: { kind: 'permissionRequest' } });
    });

    it('session_end → sessionEnd with reason', () => {
      expect(
        aoProvider.normalizeHookEvent(
          wire({ event: 'session_end', cwd: undefined, reason: 'exit 0' }),
        ),
      ).toEqual({ sessionId: 'ses_abc123', event: { kind: 'sessionEnd', reason: 'exit 0' } });
    });

    it('session_end without reason → sessionEnd with undefined reason', () => {
      expect(
        aoProvider.normalizeHookEvent(wire({ event: 'session_end', cwd: undefined })),
      ).toEqual({ sessionId: 'ses_abc123', event: { kind: 'sessionEnd', reason: undefined } });
    });

    it('accepts a session_id of exactly the maximum length', () => {
      const id = 's'.repeat(AO_SESSION_ID_MAX_LENGTH);
      expect(aoProvider.normalizeHookEvent(wire({ session_id: id }))?.sessionId).toBe(id);
    });
  });

  describe('normalizeHookEvent — invalid bodies return null', () => {
    it.each([
      ['wrong v (2)', wire({ v: 2 })],
      ['wrong v (0)', wire({ v: 0 })],
      ['string v', wire({ v: '1' })],
      ['missing v', wire({ v: undefined })],
      ['unknown event', wire({ event: 'tool_progress' })],
      ['empty event', wire({ event: '' })],
      ['non-string event', wire({ event: 42 })],
      ['missing session_id', wire({ session_id: undefined })],
      ['empty session_id', wire({ session_id: '' })],
      ['non-string session_id', wire({ session_id: 7 })],
      ['over-long session_id', wire({ session_id: 's'.repeat(AO_SESSION_ID_MAX_LENGTH + 1) })],
      ['tool_start without tool', wire({ event: 'tool_start', tool: undefined })],
      ['tool_start with non-object tool', wire({ event: 'tool_start', tool: 'read' })],
      ['tool_start with array tool', wire({ event: 'tool_start', tool: [] })],
      ['tool_start without tool.id', wire({ event: 'tool_start', tool: { name: 'read' } })],
      ['tool_start with empty tool.id', wire({ event: 'tool_start', tool: { id: '', name: 'read' } })],
      ['tool_start without tool.name', wire({ event: 'tool_start', tool: { id: 'call_1' } })],
      ['tool_end without tool', wire({ event: 'tool_end', tool: undefined })],
      ['tool_end without tool.id', wire({ event: 'tool_end', tool: { name: 'read' } })],
    ])('returns null for %s', (_label, body) => {
      expect(aoProvider.normalizeHookEvent(body)).toBeNull();
    });

    it.each([
      ['null', null],
      ['undefined', undefined],
      ['a number', 42],
      ['a string', 'session_start'],
      ['a boolean', true],
      ['an array', [wire()]],
    ])('returns null for non-object body: %s', (_label, body) => {
      expect(aoProvider.normalizeHookEvent(body as unknown as Record<string, unknown>)).toBeNull();
    });

    it('never throws on junk, including a throwing getter', () => {
      const throwing = new Proxy(
        {},
        {
          get() {
            throw new Error('boom');
          },
        },
      );
      expect(() =>
        aoProvider.normalizeHookEvent(throwing as Record<string, unknown>),
      ).not.toThrow();
      expect(aoProvider.normalizeHookEvent(throwing as Record<string, unknown>)).toBeNull();
      expect(() =>
        aoProvider.normalizeHookEvent(Object.create(null) as Record<string, unknown>),
      ).not.toThrow();
    });
  });

  describe('tool sets', () => {
    it('exempts every tool name from the permission timer', () => {
      for (const name of ['Thinking', 'read', 'write', 'bash', 'some-future-tool', '']) {
        expect(aoProvider.permissionExemptTools.has(name)).toBe(true);
      }
    });

    it('spawns no sub-agent characters', () => {
      expect(aoProvider.subagentToolNames.size).toBe(0);
    });

    it('shows the reading animation for read-like OpenCode tools and Thinking', () => {
      expect([...aoProvider.readingTools].sort()).toEqual(
        ['Thinking', 'glob', 'grep', 'list', 'read', 'webfetch'].sort(),
      );
    });
  });

  describe('formatToolStatus', () => {
    it('shows Thinking... for the Thinking tool', () => {
      expect(aoProvider.formatToolStatus('Thinking')).toBe('Thinking...');
      expect(aoProvider.formatToolStatus('Thinking', { filePath: 'src/a.ts' })).toBe(
        'Thinking...',
      );
    });

    it('shows "Using <name>" with no input', () => {
      expect(aoProvider.formatToolStatus('read')).toBe('Using read');
      expect(aoProvider.formatToolStatus('read', {})).toBe('Using read');
      expect(aoProvider.formatToolStatus('read', undefined)).toBe('Using read');
    });

    it('appends the basename of filePath or path', () => {
      expect(aoProvider.formatToolStatus('read', { filePath: 'src/a.ts' })).toBe(
        'Using read (a.ts)',
      );
      expect(aoProvider.formatToolStatus('list', { path: 'C:\\work\\dir' })).toBe(
        'Using list (dir)',
      );
    });

    it('appends the command, shortened when it is too long', () => {
      expect(aoProvider.formatToolStatus('bash', { command: 'npm test' })).toBe(
        'Using bash (npm test)',
      );
      const long = 'x'.repeat(AO_TOOL_DETAIL_MAX_LENGTH + 10);
      expect(aoProvider.formatToolStatus('bash', { command: long })).toBe(
        `Using bash (${'x'.repeat(AO_TOOL_DETAIL_MAX_LENGTH)}\u2026)`,
      );
    });

    it('prefers filePath over path over command and ignores non-string details', () => {
      expect(
        aoProvider.formatToolStatus('edit', {
          filePath: 'src/a.ts',
          path: 'ignored',
          command: 'ignored',
        }),
      ).toBe('Using edit (a.ts)');
      expect(aoProvider.formatToolStatus('bash', { command: 7 })).toBe('Using bash');
    });
  });
});

describe('POST /api/hooks/ao over HTTP', () => {
  it('adopts an ao worker in any folder, sends its tools, and removes it on session_end', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pxl-ao-folder-'));
    const token = 'ao-test-token';
    const store = new AgentStateStore();
    // The runtime's own provider is Claude; ao events are resolved by providerId.
    const runtime = new AgentRuntime(store, claudeProvider);
    const { app, port } = await createHttpServer({
      embedded: true,
      token,
      store,
      runtime,
      onHookEvent: (providerId, event) => runtime.handleHookEvent(providerId, event),
    });
    const broadcasts: Array<Record<string, unknown>> = [];
    store.on('broadcast', (message) => broadcasts.push(message));
    const created: Array<Record<string, unknown>> = [];
    store.on('agentAdded', (id, agent) => created.push(agentCreatedMessage(id, agent)));
    const post = (body: unknown): Promise<Response> =>
      fetch(`http://127.0.0.1:${port}/api/hooks/ao`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });

    try {
      // An invalid version is accepted by the route but ignored by the provider.
      const invalid = await post(wire({ v: 2 }));
      expect(invalid.status).toBe(200);
      expect(store.size).toBe(0);

      const start = await post(
        wire({ session_id: 'ao_http_1', cwd: folder, label: 'ao-coder' }),
      );
      expect(start.status).toBe(200);
      // session_start alone is pending, awaiting a confirmation event.
      expect(store.size).toBe(0);

      const toolStart = await post({
        v: 1,
        event: 'tool_start',
        session_id: 'ao_http_1',
        tool: { id: 'call_1', name: 'read', input: { filePath: 'src/a.ts' } },
      });
      expect(toolStart.status).toBe(200);

      const agents = [...store.values()];
      expect(agents).toHaveLength(1);
      const agent = agents[0];
      expect(agent.sessionId).toBe('ao_http_1');
      expect(agent.isExternal).toBe(true);
      expect(agent.cwd).toBe(folder);
      expect(agent.nickname).toBe('ao-coder');
      expect(existingAgentNicknames(store)).toEqual({ [agent.id]: 'ao-coder' });
      expect(created).toContainEqual(
        expect.objectContaining({ type: 'agentCreated', id: agent.id, nickname: 'ao-coder' }),
      );
      expect(broadcasts).toContainEqual({
        type: 'agentToolStart',
        id: agent.id,
        toolId: 'call_1',
        status: 'Using read (a.ts)',
        toolName: 'read',
      });

      expect(
        (
          await post({
            v: 1,
            event: 'tool_end',
            session_id: 'ao_http_1',
            tool: { id: 'call_1' },
          })
        ).status,
      ).toBe(200);
      expect(broadcasts).toContainEqual({
        type: 'agentToolDone',
        id: agent.id,
        toolId: 'call_1',
      });

      expect((await post({ v: 1, event: 'turn_end', session_id: 'ao_http_1' })).status).toBe(200);
      expect(
        (await post({ v: 1, event: 'session_end', session_id: 'ao_http_1', reason: 'exit 0' }))
          .status,
      ).toBe(200);
      expect(store.size).toBe(0);

      // A worker without a label gets no Nickname.
      expect(
        (await post(wire({ session_id: 'ao_http_2', cwd: folder, label: undefined }))).status,
      ).toBe(200);
      expect(
        (
          await post({
            v: 1,
            event: 'tool_start',
            session_id: 'ao_http_2',
            tool: { id: 'call_2', name: 'read' },
          })
        ).status,
      ).toBe(200);
      const [unlabeled] = [...store.values()];
      expect(unlabeled.sessionId).toBe('ao_http_2');
      expect(unlabeled.nickname).toBeUndefined();
      expect(existingAgentNicknames(store)).toEqual({});
      expect(created).toContainEqual(
        expect.objectContaining({ type: 'agentCreated', id: unlabeled.id }),
      );
      expect(created.find((m) => m.id === unlabeled.id)?.nickname).toBeUndefined();
    } finally {
      await app.close();
      runtime.dispose();
      store.dispose();
      removeTempDir(folder);
    }
  });
});
