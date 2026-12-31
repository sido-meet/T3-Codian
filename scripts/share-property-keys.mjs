import ts from 'typescript';

/**
 * Store frequently repeated property strings once in the production CommonJS
 * module. obj.key and obj[keyConstant] address the same key on the same receiver.
 * Keep declarations, literal strings, dynamic keys and private fields intact.
 * @param {string} code
 */
export function sharePropertyKeys(code) {
  const file = ts.createSourceFile('main.js', code, ts.ScriptTarget.ES2022, false, ts.ScriptKind.JS);
  const identifiers = new Set();
  const accesses = new Map();
  function visit(node) {
    if (ts.isIdentifier(node)) identifiers.add(node.text);
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name)) {
      const key = node.name.text;
      if (key.length > 4) {
        const start = node.questionDotToken?.end ?? node.expression.end;
        if (!accesses.has(key)) accesses.set(key, []);
        accesses.get(key).push({ start, end: node.end });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);

  const declarations = [];
  const edits = [];
  let index = 0;
  const ranked = [...accesses].sort((a, b) => b[1].length - a[1].length);
  for (const [key, ranges] of ranked) {
    while (identifiers.has('$' + index.toString(36))) index++;
    const alias = '$' + index.toString(36);
    const declaration = alias + '=' + JSON.stringify(key);
    const replacement = '[' + alias + ']';
    const savings = ranges.reduce((total, { start, end }) => total + end - start - replacement.length, 0);
    if (savings <= declaration.length + 1) continue;
    index++;
    declarations.push(declaration);
    for (const range of ranges) edits.push({ ...range, replacement });
  }
  if (!edits.length) return code;

  // The directive prologue must stay at the head of the module.
  let cursor = 0;
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    cursor = statement.end;
  }
  const chunks = [code.slice(0, cursor), ';const ', declarations.join(','), ';'];
  for (const { start, end, replacement } of edits.sort((a, b) => a.start - b.start)) {
    chunks.push(code.slice(cursor, start), replacement);
    cursor = end;
  }
  chunks.push(code.slice(cursor));
  const result = chunks.join('');
  return result.length < code.length ? result : code;
}
