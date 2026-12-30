import ts from 'typescript';

/**
 * esbuild mangles properties across the whole bundle. Only allow private names
 * used exclusively by the view via this.name, never shared or string keys.
 * @param {string} source
 * @param {string} otherSources
 */
export function privateViewProperties(source, otherSources) {
  const file = ts.createSourceFile('view.ts', source, ts.ScriptTarget.Latest, true);
  const names = new Set();
  const reserved = new Set(otherSources.match(/\w+/g));
  function visit(node) {
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      if (parent.name === node && ts.isClassDeclaration(parent.parent)
        && parent.parent.name?.text === 'ObsidianT3CodeView'
        && parent.modifiers?.some(mod => mod.kind === ts.SyntaxKind.PrivateKeyword)
        && /^\w{8,}$/.test(node.text)) {
        names.add(node.text);
      } else if (!(ts.isPropertyAccessExpression(parent) && parent.name === node
        && parent.expression.kind === ts.SyntaxKind.ThisKeyword)) {
        reserved.add(node.text);
      }
    } else if (ts.isStringLiteralLike(node)) {
      reserved.add(node.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  const exclusive = [...names].filter(name => !reserved.has(name));
  if (!exclusive.length) throw new Error('No exclusive private sidebar properties found');
  return {
    mangleProps: new RegExp('^(' + exclusive.join('|') + ')$'),
    // ItemView also inherits host-owned names, including short ones.
    mangleCache: Object.fromEntries(exclusive.map((name, index) => [name, '_v' + index.toString(36)])),
  };
}
