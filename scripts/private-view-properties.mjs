import ts from 'typescript';

const allowedClasses = new Set(['ConfirmModal', 'EditAuditModal', 'EditReviewModal', 'ObsidianT3CodePlugin', 'SettingsTab', 'ObsidianT3CodeView', 'RpcBackend', 'RpcTransport', 'RpcSubscriptions', 'RpcThreadService', 'T3BackendManager', 'T3AuthManager', 'T3Rpc', 'T3Store', 'Transcript', 'VaultSafetyGuard', 'LifecycleSupersededError', 'UncertainWriteError']);

/**
 * esbuild renames properties bundle-wide. A name must be private to one
 * allowed class and every reference must be a direct this.name in that class.
 * @param {string[]} sources
 */
export function privateBundleProperties(sources) {
  const names = new Set();
  const owners = new Map();
  const reserved = new Set();
  const references = new Map();

  function visit(node, owner) {
    if (ts.isClassLike(node)) {
      owner = ts.isClassDeclaration(node) && allowedClasses.has(node.name?.text) ? node : undefined;
    } else if (ts.isFunctionLike(node) && !ts.isArrowFunction(node) && node.parent !== owner) {
      owner = undefined;
    }
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const name = node.text;
      const isPrivate = owner && parent.parent === owner && parent.name === node
        && parent.modifiers?.some(mod => mod.kind === ts.SyntaxKind.PrivateKeyword);
      const thisAccess = ts.isPropertyAccessExpression(parent) && parent.name === node
        && parent.expression.kind === ts.SyntaxKind.ThisKeyword;
      if (!owner || (!isPrivate && !thisAccess) || (owners.has(name) && owners.get(name) !== owner)) {
        reserved.add(name);
      } else {
        owners.set(name, owner);
        if (isPrivate && /^\w+$/.test(name)) names.add(name);
        references.set(name, (references.get(name) ?? 0) + 1);
      }
    } else if (ts.isStringLiteralLike(node)) {
      reserved.add(node.text);
    }
    ts.forEachChild(node, child => visit(child, owner));
  }
  for (const source of sources) {
    visit(ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true), undefined);
  }
  const exclusive = [...names].filter(name => !reserved.has(name));
  if (!exclusive.length) throw new Error('No exclusive private properties found');
  // Spend the shortest aliases on hot fields. Reserve every host, string and source key.
  exclusive.sort((left, right) => references.get(right) - references.get(left));
  let index = 0;
  /** @type {Record<string, string>} */
  const mangleCache = {};
  for (const name of exclusive) {
    let key;
    do {
      key = '_' + (index++).toString(36);
    } while (reserved.has(key) || owners.has(key));
    mangleCache[name] = key;
  }
  return { mangleProps: new RegExp('^(' + exclusive.join('|') + ')$'), mangleCache };
}
