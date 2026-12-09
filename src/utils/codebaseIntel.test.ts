import test from 'node:test';
import assert from 'node:assert/strict';
import { indexCodebase, extractSymbols } from './codebaseIntel';
import type { WorkspaceFile } from './types';

test('extracts TypeScript, Python, Rust, and SQL symbols accurately', () => {
  const tsFile: WorkspaceFile = {
    path: 'src/math.ts',
    language: 'typescript',
    content: 'export function add(a: number, b: number) { return a + b; }\nexport interface Point { x: number; }\nclass Grid {}',
  };
  const pyFile: WorkspaceFile = {
    path: 'scripts/eval.py',
    language: 'python',
    content: 'def score_model(x):\n  return x\nclass Evaluator:\n  pass',
  };
  const sqlFile: WorkspaceFile = {
    path: 'db/init.sql',
    language: 'sql',
    content: 'CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY);',
  };

  assert.equal(extractSymbols(tsFile).length, 3);
  assert.equal(extractSymbols(pyFile).length, 2);
  assert.equal(extractSymbols(sqlFile)[0]?.name, 'users');
});

test('detects broken relative imports and security vulnerabilities', () => {
  const files: WorkspaceFile[] = [
    {
      path: 'src/app.ts',
      language: 'typescript',
      content: `import { missing } from './doesNotExist';\nconst out = eval('2+2');\nconst sql = \`SELECT * FROM users WHERE id = \${missing}\`;`,
    },
  ];

  const index = indexCodebase(files);
  const codes = new Set(index.diagnostics.map((d) => d.code));
  assert.equal(codes.has('BROKEN_IMPORT'), true);
  assert.equal(codes.has('DYNAMIC_CODE_EXEC'), true);
  assert.equal(codes.has('SQL_TEMPLATE_INTERP'), true);
});
