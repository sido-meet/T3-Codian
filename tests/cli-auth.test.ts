import { expect, it } from 'vitest';
import { cliInvocation } from '../src/t3/cli';

it('safely invokes the installed Windows batch wrapper for auth commands', () => {
  expect(cliInvocation('C:\\Program Files\\T3\\t3.cmd', ['auth', 'session', 'issue'], 'win32').args.at(-1))
    .toContain('"C:\\Program Files\\T3\\t3.cmd"');
  expect(() => cliInvocation('C:\\t3.cmd', ['auth', 'session', 'x&whoami'], 'win32')).toThrow();
  expect(cliInvocation('/usr/local/bin/t3', ['auth', 'session', 'issue'], 'linux').args)
    .toEqual(['auth', 'session', 'issue']);
});
