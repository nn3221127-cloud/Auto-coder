export type WorkspaceLanguage =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'c'
  | 'cpp'
  | 'java'
  | 'html'
  | 'css'
  | 'sql'
  | 'rust'
  | 'go'
  | 'php'
  | 'json'
  | 'markdown'
  | 'plaintext';

export interface WorkspaceFile {
  id?: number;
  path: string;
  language: WorkspaceLanguage;
  content: string;
  updatedAt?: string;
}

export interface WorkspaceProject {
  id: number;
  name: string;
  description: string;
  primaryLanguage: string;
  architectureNotes: string;
  files: WorkspaceFile[];
  updatedAt?: string;
}

export interface GroundingSource {
  type: 'web' | 'maps';
  title: string;
  uri: string;
  snippets?: string[];
}

export interface ProposedPatch {
  path: string;
  action: 'create' | 'update' | 'delete';
  language: WorkspaceLanguage;
  content: string;
  rationale: string;
}

export interface ReasoningStage {
  stage: string;
  status: 'completed' | 'running' | 'failed';
  summary: string;
  tradeoffs?: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model: string;
  mode: 'chat' | 'autonomous' | 'search' | 'maps';
  createdAt: string;
  sources?: GroundingSource[];
  patches?: ProposedPatch[];
  stages?: ReasoningStage[];
  thinkingUsed?: boolean;
}

export interface MemoryItem {
  id: number;
  category: 'preference' | 'architecture' | 'convention' | 'decision' | 'solution';
  title: string;
  content: string;
  language: string;
  createdAt: string;
}

export interface FeedbackLesson {
  id: number;
  projectId?: number | null;
  taskSummary: string;
  outcome: 'passed' | 'failed' | 'corrected';
  whatWorked: string;
  whatFailed: string;
  lesson: string;
  createdAt: string;
}

export interface TrainingExample {
  id: number;
  datasetVersion: string;
  prompt: string;
  completion: string;
  language: string;
  evalScore: number;
  approved: boolean;
  consentGranted: boolean;
  createdAt: string;
}

export interface AuditEntry {
  id: number;
  action: string;
  target: string;
  status: 'allowed' | 'blocked' | 'verified' | 'error';
  details: string;
  createdAt: string;
}

export interface TestCaseResult {
  name: string;
  file: string;
  status: 'passed' | 'failed';
  durationMs: number;
  error?: string;
}

export interface SandboxExecutionResult {
  success: boolean;
  exitCode: number;
  stdout: string[];
  stderr: string[];
  durationMs: number;
  runtime: string;
  error?: string;
}

export interface SandboxTestReport {
  verified: boolean;
  total: number;
  passed: number;
  failed: number;
  durationMs: number;
  cases: TestCaseResult[];
  stdout: string[];
  error?: string;
}

export type GeminiCodingModel =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

export type AgentPersona =
  | 'principal-architect'
  | 'debugger'
  | 'code-reviewer'
  | 'security-auditor'
  | 'test-engineer';

export interface WorkspaceSettings {
  theme: 'dark' | 'light';
  defaultModel: GeminiCodingModel;
  highThinkingDefault: boolean;
  sandboxTimeoutMs: number;
  requireDestructiveConfirm: boolean;
  fineTuningConsent: boolean;
}

export function detectLanguageFromPath(filePath: string): WorkspaceLanguage {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.c') || lower.endsWith('.h')) return 'c';
  if (lower.endsWith('.cpp') || lower.endsWith('.cc') || lower.endsWith('.hpp')) return 'cpp';
  if (lower.endsWith('.java')) return 'java';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.sql')) return 'sql';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.php')) return 'php';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md')) return 'markdown';
  return 'plaintext';
}

export function isValidVirtualPath(filePath: string): boolean {
  if (!filePath || filePath.length > 200) return false;
  if (filePath.startsWith('/') || filePath.startsWith('\\')) return false;
  if (filePath.includes('..') || filePath.includes('\0')) return false;
  return /^[a-zA-Z0-9._\-/]+$/.test(filePath);
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
