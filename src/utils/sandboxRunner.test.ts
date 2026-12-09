import test from 'node:test';
import assert from 'node:assert/strict';
import { executeWorkspaceFile, runWorkspaceTests } from './sandboxRunner';
import { SEEDED_PROJECTS } from './starterProjects';

test('executes seeded TypeScript entry file inside isolated VM sandbox', () => {
  const files = SEEDED_PROJECTS[0].files;
  const result = executeWorkspaceFile(files, 'src/engine/runner.ts');
  assert.equal(result.success, true);
  assert.equal(result.exitCode, 0);
  assert.ok(result.stdout.some((line) => line.includes('Execution order:')));
});

test('runs workspace test suite and reports verified passing cases', () => {
  const files = SEEDED_PROJECTS[0].files;
  const report = runWorkspaceTests(files);
  assert.equal(report.verified, true);
  assert.equal(report.total, 3);
  assert.equal(report.passed, 3);
  assert.equal(report.failed, 0);
});

test('blocks access to host process and arbitrary node built-ins inside sandbox', () => {
  const result = executeWorkspaceFile(
    [
      {
        path: 'src/escape.ts',
        language: 'typescript',
        content: `const cp = require('node:child_process'); console.log(cp);`,
      },
    ],
    'src/escape.ts'
  );
  assert.equal(result.success, false);
  assert.ok((result.error ?? '').includes('Sandbox blocked'));
});
