import type { WorkspaceFile } from './types';

export interface CodeSymbol {
  name: string;
  kind: 'function' | 'class' | 'interface' | 'type' | 'const' | 'table' | 'struct';
  file: string;
  line: number;
  exported: boolean;
}

export interface DependencyEdge {
  from: string;
  to: string;
  specifier: string;
  resolved: boolean;
}

export interface StaticDiagnostic {
  file: string;
  line: number;
  severity: 'error' | 'warning' | 'security';
  code: string;
  message: string;
  suggestion: string;
}

export interface CodebaseIndex {
  fileCount: number;
  totalLines: number;
  languages: Record<string, number>;
  symbols: CodeSymbol[];
  edges: DependencyEdge[];
  diagnostics: StaticDiagnostic[];
  architectureSummary: string;
}

function resolveRelativePath(fromFile: string, specifier: string, fileSet: Set<string>): string | null {
  if (!specifier.startsWith('.')) return null;
  const fromParts = fromFile.split('/');
  fromParts.pop();
  const specParts = specifier.split('/');

  for (const part of specParts) {
    if (part === '.' || part === '') continue;
    if (part === '..') {
      if (fromParts.length === 0) return null;
      fromParts.pop();
    } else {
      fromParts.push(part);
    }
  }

  const base = fromParts.join('/');
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.py`,
    `${base}/index.ts`,
    `${base}/index.js`,
  ];

  for (const candidate of candidates) {
    if (fileSet.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function extractSymbols(file: WorkspaceFile): CodeSymbol[] {
  const symbols: CodeSymbol[] = [];
  const lines = file.content.split('\n');

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    const lineNum = idx + 1;

    if (file.language === 'typescript' || file.language === 'javascript') {
      const fnMatch = line.match(/^(export\s+)?(async\s+)?function\s+([A-Za-z0-9_$]+)/);
      if (fnMatch) {
        symbols.push({
          name: fnMatch[3],
          kind: 'function',
          file: file.path,
          line: lineNum,
          exported: Boolean(fnMatch[1]),
        });
        return;
      }

      const classMatch = line.match(/^(export\s+)?class\s+([A-Za-z0-9_$]+)/);
      if (classMatch) {
        symbols.push({
          name: classMatch[2],
          kind: 'class',
          file: file.path,
          line: lineNum,
          exported: Boolean(classMatch[1]),
        });
        return;
      }

      const ifaceMatch = line.match(/^(export\s+)?interface\s+([A-Za-z0-9_$]+)/);
      if (ifaceMatch) {
        symbols.push({
          name: ifaceMatch[2],
          kind: 'interface',
          file: file.path,
          line: lineNum,
          exported: Boolean(ifaceMatch[1]),
        });
        return;
      }

      const typeMatch = line.match(/^(export\s+)?type\s+([A-Za-z0-9_$]+)\s*=/);
      if (typeMatch) {
        symbols.push({
          name: typeMatch[2],
          kind: 'type',
          file: file.path,
          line: lineNum,
          exported: Boolean(typeMatch[1]),
        });
        return;
      }

      const arrowConst = line.match(
        /^(export\s+)?const\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z0-9_$]+)\s*(?::[^=]+)?=>/
      );
      if (arrowConst) {
        symbols.push({
          name: arrowConst[2],
          kind: 'const',
          file: file.path,
          line: lineNum,
          exported: Boolean(arrowConst[1]),
        });
      }
    } else if (file.language === 'python') {
      const defMatch = line.match(/^(async\s+)?def\s+([A-Za-z0-9_]+)/);
      if (defMatch) {
        symbols.push({
          name: defMatch[2],
          kind: 'function',
          file: file.path,
          line: lineNum,
          exported: !defMatch[2].startsWith('_'),
        });
      }
      const pyClass = line.match(/^class\s+([A-Za-z0-9_]+)/);
      if (pyClass) {
        symbols.push({
          name: pyClass[1],
          kind: 'class',
          file: file.path,
          line: lineNum,
          exported: true,
        });
      }
    } else if (file.language === 'rust') {
      const rsFn = line.match(/^(pub\s+)?(async\s+)?fn\s+([A-Za-z0-9_]+)/);
      if (rsFn) {
        symbols.push({
          name: rsFn[3],
          kind: 'function',
          file: file.path,
          line: lineNum,
          exported: Boolean(rsFn[1]),
        });
      }
      const rsStruct = line.match(/^(pub\s+)?struct\s+([A-Za-z0-9_]+)/);
      if (rsStruct) {
        symbols.push({
          name: rsStruct[2],
          kind: 'struct',
          file: file.path,
          line: lineNum,
          exported: Boolean(rsStruct[1]),
        });
      }
    } else if (file.language === 'go') {
      const goFn = line.match(/^func\s+(?:\([^)]+\)\s*)?([A-Za-z0-9_]+)/);
      if (goFn) {
        symbols.push({
          name: goFn[1],
          kind: 'function',
          file: file.path,
          line: lineNum,
          exported: /^[A-Z]/.test(goFn[1]),
        });
      }
    } else if (file.language === 'sql') {
      const tbl = line.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_."]+)/i);
      if (tbl) {
        symbols.push({
          name: tbl[1].replace(/"/g, ''),
          kind: 'table',
          file: file.path,
          line: lineNum,
          exported: true,
        });
      }
    }
  });

  return symbols;
}

export function scanSecurityAndErrors(files: WorkspaceFile[], edges: DependencyEdge[]): StaticDiagnostic[] {
  const diagnostics: StaticDiagnostic[] = [];

  for (const edge of edges) {
    if (edge.specifier.startsWith('.') && !edge.resolved) {
      diagnostics.push({
        file: edge.from,
        line: 1,
        severity: 'error',
        code: 'BROKEN_IMPORT',
        message: `Unresolved relative import "${edge.specifier}"`,
        suggestion: 'Verify the target filename and relative path inside the workspace.',
      });
    }
  }

  for (const file of files) {
    const lines = file.content.split('\n');
    lines.forEach((line, idx) => {
      const lineNum = idx + 1;

      if (/\beval\s*\(/.test(line) || /new\s+Function\s*\(/.test(line)) {
        diagnostics.push({
          file: file.path,
          line: lineNum,
          severity: 'security',
          code: 'DYNAMIC_CODE_EXEC',
          message: 'Dynamic code evaluation detected (eval / new Function).',
          suggestion: 'Replace with a safe parser or explicit dispatch table.',
        });
      }

      if (/dangerouslySetInnerHTML|\.innerHTML\s*=/.test(line)) {
        diagnostics.push({
          file: file.path,
          line: lineNum,
          severity: 'security',
          code: 'RAW_HTML_INJECTION',
          message: 'Unsafe raw HTML sink detected.',
          suggestion: 'Use safe framework text interpolation instead of raw HTML assignment.',
        });
      }

      if (/(AIza[0-9A-Za-z\-_]{20,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,})/.test(line)) {
        diagnostics.push({
          file: file.path,
          line: lineNum,
          severity: 'security',
          code: 'HARDCODED_SECRET',
          message: 'Potential hardcoded API key or access token found in source code.',
          suggestion: 'Move credentials to server-side environment variables.',
        });
      }

      if (/(SELECT|INSERT|UPDATE|DELETE)[\s\S]*\$\{[^}]+\}/i.test(line)) {
        diagnostics.push({
          file: file.path,
          line: lineNum,
          severity: 'security',
          code: 'SQL_TEMPLATE_INTERP',
          message: 'String interpolation inside a SQL statement may allow injection.',
          suggestion: 'Use parameterized queries or Drizzle query builders.',
        });
      }

      if (/TODO|FIXME/.test(line)) {
        diagnostics.push({
          file: file.path,
          line: lineNum,
          severity: 'warning',
          code: 'OPEN_MARKER',
          message: `Unresolved marker: ${line.trim().slice(0, 72)}`,
          suggestion: 'Complete or remove the pending marker before shipping.',
        });
      }
    });

    if (file.language === 'json') {
      try {
        JSON.parse(file.content);
      } catch (err) {
        diagnostics.push({
          file: file.path,
          line: 1,
          severity: 'error',
          code: 'INVALID_JSON',
          message: err instanceof Error ? err.message : 'Invalid JSON syntax',
          suggestion: 'Fix syntax errors in the JSON document.',
        });
      }
    }
  }

  return diagnostics;
}

export function indexCodebase(files: WorkspaceFile[]): CodebaseIndex {
  const fileSet = new Set(files.map((f) => f.path));
  const languages: Record<string, number> = {};
  const symbols: CodeSymbol[] = [];
  const edges: DependencyEdge[] = [];
  let totalLines = 0;

  for (const file of files) {
    totalLines += file.content.split('\n').length;
    languages[file.language] = (languages[file.language] ?? 0) + 1;
    symbols.push(...extractSymbols(file));

    const importRegex = /(?:import\s+[\s\S]*?\s+from\s+|require\s*\(\s*)['"]([^'"]+)['"]/g;
    let match: RegExpExecArray | null;
    while ((match = importRegex.exec(file.content)) !== null) {
      const specifier = match[1];
      const resolved = resolveRelativePath(file.path, specifier, fileSet);
      edges.push({
        from: file.path,
        to: resolved ?? specifier,
        specifier,
        resolved: specifier.startsWith('.') ? Boolean(resolved) : true,
      });
    }
  }

  const diagnostics = scanSecurityAndErrors(files, edges);
  const dirs = new Set(
    files
      .map((f) => f.path.split('/').slice(0, -1).join('/'))
      .filter(Boolean)
  );
  const primaryLangs = Object.entries(languages)
    .sort((a, b) => b[1] - a[1])
    .map(([lang, count]) => `${lang} (${count})`)
    .join(', ');

  const testFiles = files.filter((f) => /\.test\.|\.spec\.|tests\//.test(f.path)).length;
  const architectureSummary = `${files.length} files across ${Math.max(1, dirs.size)} module layer(s) [${primaryLangs || 'empty'}] · ${symbols.length} indexed symbols · ${testFiles} test suite(s)`;

  return {
    fileCount: files.length,
    totalLines,
    languages,
    symbols,
    edges,
    diagnostics,
    architectureSummary,
  };
}

export function buildCodebaseContextPrompt(files: WorkspaceFile[], maxChars = 24000): string {
  const index = indexCodebase(files);
  const header = [
    `Repository Summary: ${index.architectureSummary}`,
    `Diagnostics: ${index.diagnostics.length} finding(s)`,
    '',
    'Indexed Files:',
    ...files.map((f) => `- ${f.path} (${f.language}, ${f.content.split('\n').length} lines)`),
    '',
  ].join('\n');

  let body = '';
  for (const file of files) {
    const block = `\n--- FILE: ${file.path} (${file.language}) ---\n${file.content}\n`;
    if (header.length + body.length + block.length > maxChars) {
      body += `\n--- FILE: ${file.path} (truncated due to context budget) ---\n`;
      break;
    }
    body += block;
  }

  return `${header}${body}`;
}
