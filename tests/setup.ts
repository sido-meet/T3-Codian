// Obsidian plugins run in the desktop renderer where `window` exists. Vitest runs
// these tests under Node, so alias `window` to `globalThis` for source modules
// that follow the Obsidian guideline of using `window.setTimeout` / `window.fetch`.
const scope = globalThis as unknown as { window?: unknown };
if (typeof scope.window === 'undefined') {
  scope.window = globalThis;
}
const browser = scope.window as { confirm?: (message: string) => boolean };
if (typeof browser.confirm !== 'function') {
  browser.confirm = () => true;
}
