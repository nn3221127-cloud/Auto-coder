import type { FeedbackLesson, MemoryItem, TrainingExample, WorkspaceProject } from './types';

export const SEEDED_PROJECTS: WorkspaceProject[] = [
  {
    id: 1,
    name: 'task-scheduler-core',
    description: 'Priority-aware DAG task scheduler with topological cycle detection and retry backoff.',
    primaryLanguage: 'typescript',
    architectureNotes: 'Pure TypeScript core engine under src/engine with zero external runtime deps and isolated unit tests under src/tests.',
    files: [
      {
        path: 'src/engine/scheduler.ts',
        language: 'typescript',
        content: `export interface ScheduledTask {
  id: string;
  priority: number;
  dependsOn: string[];
  estimatedMs: number;
}

export interface ExecutionPlan {
  order: string[];
  totalEstimatedMs: number;
  parallelWaves: string[][];
}

export function buildExecutionPlan(tasks: ScheduledTask[]): ExecutionPlan {
  const byId = new Map<string, ScheduledTask>();
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const task of tasks) {
    byId.set(task.id, task);
    inDegree.set(task.id, 0);
    dependents.set(task.id, []);
  }

  for (const task of tasks) {
    for (const dep of task.dependsOn) {
      if (!byId.has(dep)) {
        throw new Error(\`Unknown dependency "\${dep}" referenced by task "\${task.id}"\`);
      }
      dependents.get(dep)!.push(task.id);
      inDegree.set(task.id, (inDegree.get(task.id) ?? 0) + 1);
    }
  }

  const order: string[] = [];
  const parallelWaves: string[][] = [];
  let ready = tasks
    .filter((t) => (inDegree.get(t.id) ?? 0) === 0)
    .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));

  while (ready.length > 0) {
    const wave = ready.map((t) => t.id);
    parallelWaves.push(wave);

    const nextReady: ScheduledTask[] = [];
    for (const current of ready) {
      order.push(current.id);
      for (const nextId of dependents.get(current.id) ?? []) {
        const remaining = (inDegree.get(nextId) ?? 1) - 1;
        inDegree.set(nextId, remaining);
        if (remaining === 0) {
          nextReady.push(byId.get(nextId)!);
        }
      }
    }

    ready = nextReady.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  }

  if (order.length !== tasks.length) {
    throw new Error('Cyclic dependency detected in task graph');
  }

  const totalEstimatedMs = tasks.reduce((sum, t) => sum + t.estimatedMs, 0);
  return { order, totalEstimatedMs, parallelWaves };
}

export function computeBackoffMs(attempt: number, baseMs = 200, maxMs = 5000): number {
  if (attempt < 1) return baseMs;
  return Math.min(maxMs, baseMs * Math.pow(2, attempt - 1));
}
`,
      },
      {
        path: 'src/engine/runner.ts',
        language: 'typescript',
        content: `import { buildExecutionPlan, computeBackoffMs, type ScheduledTask } from './scheduler';

const samplePipeline: ScheduledTask[] = [
  { id: 'index-repo', priority: 10, dependsOn: [], estimatedMs: 120 },
  { id: 'typecheck', priority: 8, dependsOn: ['index-repo'], estimatedMs: 240 },
  { id: 'security-scan', priority: 9, dependsOn: ['index-repo'], estimatedMs: 180 },
  { id: 'unit-tests', priority: 7, dependsOn: ['typecheck', 'security-scan'], estimatedMs: 310 },
  { id: 'package-build', priority: 5, dependsOn: ['unit-tests'], estimatedMs: 420 },
];

const plan = buildExecutionPlan(samplePipeline);
console.log('Execution order:', plan.order.join(' -> '));
console.log('Parallel waves:', plan.parallelWaves.length);
console.log('Total estimated ms:', plan.totalEstimatedMs);
console.log('Retry attempt 3 backoff:', computeBackoffMs(3), 'ms');
`,
      },
      {
        path: 'src/tests/scheduler.test.ts',
        language: 'typescript',
        content: `import { buildExecutionPlan, computeBackoffMs } from '../engine/scheduler';

declare function test(name: string, fn: () => void): void;
declare const assert: {
  equal(a: unknown, b: unknown): void;
  deepEqual(a: unknown, b: unknown): void;
  throws(fn: () => unknown): void;
};

test('orders tasks respecting dependencies and priority', () => {
  const plan = buildExecutionPlan([
    { id: 'lint', priority: 5, dependsOn: ['parse'], estimatedMs: 50 },
    { id: 'parse', priority: 10, dependsOn: [], estimatedMs: 40 },
    { id: 'sec', priority: 9, dependsOn: ['parse'], estimatedMs: 60 },
  ]);

  assert.deepEqual(plan.order, ['parse', 'sec', 'lint']);
  assert.equal(plan.totalEstimatedMs, 150);
  assert.equal(plan.parallelWaves.length, 2);
});

test('detects circular dependencies and throws', () => {
  assert.throws(() =>
    buildExecutionPlan([
      { id: 'a', priority: 1, dependsOn: ['b'], estimatedMs: 10 },
      { id: 'b', priority: 1, dependsOn: ['a'], estimatedMs: 10 },
    ])
  );
});

test('caps exponential retry backoff at maxMs', () => {
  assert.equal(computeBackoffMs(1, 200, 1000), 200);
  assert.equal(computeBackoffMs(3, 200, 1000), 800);
  assert.equal(computeBackoffMs(5, 200, 1000), 1000);
});
`,
      },
      {
        path: 'db/schema.sql',
        language: 'sql',
        content: `CREATE TABLE IF NOT EXISTS pipeline_runs (
  id SERIAL PRIMARY KEY,
  project_name TEXT NOT NULL,
  status TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS task_executions (
  id SERIAL PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES pipeline_runs(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  succeeded BOOLEAN NOT NULL DEFAULT FALSE
);
`,
      },
      {
        path: 'scripts/metrics_summary.py',
        language: 'python',
        content: `from dataclasses import dataclass
from typing import List


@dataclass
class RunMetric:
    task_id: str
    duration_ms: int
    passed: bool


def summarize_runs(metrics: List[RunMetric]) -> dict:
    total = len(metrics)
    passed = sum(1 for item in metrics if item.passed)
    avg_ms = round(sum(item.duration_ms for item in metrics) / total, 2) if total else 0.0
    return {
        "total": total,
        "passed": passed,
        "pass_rate": round((passed / total) * 100, 1) if total else 0.0,
        "avg_duration_ms": avg_ms,
    }
`,
      },
    ],
  },
  {
    id: 2,
    name: 'polyglot-api-kit',
    description: 'Cross-language API rate limiter and token bucket reference service (TypeScript, Go, Rust).',
    primaryLanguage: 'typescript',
    architectureNotes: 'Reference implementations of token bucket rate limiting across TS, Rust, and Go with shared contract tests.',
    files: [
      {
        path: 'src/rateLimiter.ts',
        language: 'typescript',
        content: `export class TokenBucket {
  private tokens: number;
  private lastRefillMs: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    nowMs = Date.now()
  ) {
    this.tokens = capacity;
    this.lastRefillMs = nowMs;
  }

  consume(cost = 1, nowMs = Date.now()): boolean {
    const elapsedSec = Math.max(0, (nowMs - this.lastRefillMs) / 1000);
    this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.refillPerSecond);
    this.lastRefillMs = nowMs;

    if (this.tokens >= cost) {
      this.tokens -= cost;
      return true;
    }
    return false;
  }

  available(): number {
    return Math.floor(this.tokens);
  }
}
`,
      },
      {
        path: 'src/rateLimiter.test.ts',
        language: 'typescript',
        content: `import { TokenBucket } from './rateLimiter';

declare function test(name: string, fn: () => void): void;
declare const assert: {
  equal(a: unknown, b: unknown): void;
};

test('allows bursts up to capacity and refills over time', () => {
  const bucket = new TokenBucket(2, 1, 1000);
  assert.equal(bucket.consume(1, 1000), true);
  assert.equal(bucket.consume(1, 1000), true);
  assert.equal(bucket.consume(1, 1000), false);
  assert.equal(bucket.consume(1, 2100), true);
});
`,
      },
      {
        path: 'rust/bucket.rs',
        language: 'rust',
        content: `pub struct TokenBucket {
    capacity: f64,
    tokens: f64,
    refill_per_sec: f64,
}

impl TokenBucket {
    pub fn new(capacity: f64, refill_per_sec: f64) -> Self {
        Self { capacity, tokens: capacity, refill_per_sec }
    }

    pub fn allow(&mut self, cost: f64, elapsed_sec: f64) -> bool {
        self.tokens = (self.tokens + elapsed_sec * self.refill_per_sec).min(self.capacity);
        if self.tokens >= cost {
            self.tokens -= cost;
            true
        } else {
            false
        }
    }
}
`,
      },
    ],
  },
];

export const SEEDED_MEMORIES: MemoryItem[] = [
  {
    id: 101,
    category: 'preference',
    title: 'Strict TypeScript & Pure Logic Separation',
    content: 'Prefer strict TypeScript with pure domain logic decoupled from UI components and verified by deterministic unit tests.',
    language: 'typescript',
    createdAt: new Date(Date.now() - 86400_000 * 2).toISOString(),
  },
  {
    id: 102,
    category: 'convention',
    title: 'Parameterized SQL Queries Only',
    content: 'All relational database access must use Drizzle ORM or parameterized queries—never string interpolation in SQL statements.',
    language: 'sql',
    createdAt: new Date(Date.now() - 86400_000).toISOString(),
  },
  {
    id: 103,
    category: 'architecture',
    title: 'Server-Side API Secret Boundary',
    content: 'Keep all AI model SDK calls and external credentials strictly on the Express backend with Zod request validation.',
    language: 'general',
    createdAt: new Date(Date.now() - 3600_000 * 6).toISOString(),
  },
];

export const SEEDED_FEEDBACK: FeedbackLesson[] = [
  {
    id: 201,
    projectId: 1,
    taskSummary: 'Implement DAG cycle detection in scheduler.ts',
    outcome: 'passed',
    whatWorked: 'Kahn topological sort cleanly identified parallel waves and detected cycles in O(V+E).',
    whatFailed: 'Initial draft did not tie-break equal priorities deterministically.',
    lesson: 'Always include deterministic secondary sort keys (e.g. task.id) in priority queues so tests remain reproducible.',
    createdAt: new Date(Date.now() - 3600_000 * 12).toISOString(),
  },
];

export const SEEDED_TRAINING_EXAMPLES: TrainingExample[] = [
  {
    id: 301,
    datasetVersion: 'v1.0',
    prompt: 'Write a deterministic topological scheduler that groups tasks into parallel waves and throws on cycles.',
    completion: 'Use Kahn algorithm with priority descending + id ascending tie-breaking and verify visited count equals input length.',
    language: 'typescript',
    evalScore: 96,
    approved: true,
    consentGranted: true,
    createdAt: new Date(Date.now() - 3600_000 * 24).toISOString(),
  },
];
