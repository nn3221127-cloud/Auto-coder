import React, { useState } from 'react';
import { CheckCircle2, Download, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { FeedbackLesson, MemoryItem, TrainingExample } from '../utils/types';

interface MemoryEvalViewProps {
  memories: MemoryItem[];
  onAddMemory: (input: {
    category: MemoryItem['category'];
    title: string;
    content: string;
    language: string;
  }) => Promise<void>;
  onDeleteMemory: (id: number) => Promise<void>;
  lessons: FeedbackLesson[];
  onAddLesson: (input: {
    taskSummary: string;
    outcome: FeedbackLesson['outcome'];
    whatWorked: string;
    whatFailed: string;
    lesson: string;
  }) => Promise<void>;
  trainingExamples: TrainingExample[];
  fineTuningConsent: boolean;
  onToggleConsent: (consent: boolean) => void;
  onAddTrainingExample: (input: {
    datasetVersion: string;
    prompt: string;
    completion: string;
    language: string;
    evalScore: number;
    approved: boolean;
    consentGranted: boolean;
  }) => Promise<void>;
  onToggleExampleApproval: (id: number, approved: boolean) => Promise<void>;
}

type SectionTab = 'memories' | 'feedback' | 'finetune';

export function MemoryEvalView({
  memories,
  onAddMemory,
  onDeleteMemory,
  lessons,
  onAddLesson,
  trainingExamples,
  fineTuningConsent,
  onToggleConsent,
  onAddTrainingExample,
  onToggleExampleApproval,
}: MemoryEvalViewProps) {
  const [tab, setTab] = useState<SectionTab>('memories');

  // Memory form
  const [memCategory, setMemCategory] = useState<MemoryItem['category']>('preference');
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memLanguage, setMemLanguage] = useState('typescript');

  // Feedback form
  const [fbTask, setFbTask] = useState('');
  const [fbOutcome, setFbOutcome] = useState<FeedbackLesson['outcome']>('passed');
  const [fbWorked, setFbWorked] = useState('');
  const [fbFailed, setFbFailed] = useState('');
  const [fbLesson, setFbLesson] = useState('');

  // Fine-tuning dataset form
  const [dsVersion, setDsVersion] = useState('v1.1');
  const [dsPrompt, setDsPrompt] = useState('');
  const [dsCompletion, setDsCompletion] = useState('');
  const [dsLang, setDsLang] = useState('typescript');
  const [dsScore, setDsScore] = useState(90);
  const [dsError, setDsError] = useState<string | null>(null);

  const handleMemorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memTitle.trim() || !memContent.trim()) return;
    await onAddMemory({
      category: memCategory,
      title: memTitle.trim(),
      content: memContent.trim(),
      language: memLanguage,
    });
    setMemTitle('');
    setMemContent('');
  };

  const handleFeedbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbTask.trim() || !fbLesson.trim()) return;
    await onAddLesson({
      taskSummary: fbTask.trim(),
      outcome: fbOutcome,
      whatWorked: fbWorked.trim(),
      whatFailed: fbFailed.trim(),
      lesson: fbLesson.trim(),
    });
    setFbTask('');
    setFbWorked('');
    setFbFailed('');
    setFbLesson('');
  };

  const handleTrainingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDsError(null);
    if (!fineTuningConsent) {
      setDsError('Enable explicit dataset consent first. Private chats are never added automatically.');
      return;
    }
    if (!dsPrompt.trim() || !dsCompletion.trim()) return;
    await onAddTrainingExample({
      datasetVersion: dsVersion.trim() || 'v1.1',
      prompt: dsPrompt.trim(),
      completion: dsCompletion.trim(),
      language: dsLang,
      evalScore: dsScore,
      approved: false,
      consentGranted: true,
    });
    setDsPrompt('');
    setDsCompletion('');
  };

  const exportApprovedJsonl = () => {
    const approved = trainingExamples.filter((ex) => ex.approved && ex.consentGranted);
    const jsonl = approved
      .map((ex) =>
        JSON.stringify({
          dataset_version: ex.datasetVersion,
          language: ex.language,
          eval_score: ex.evalScore,
          contents: [
            { role: 'user', parts: [{ text: ex.prompt }] },
            { role: 'model', parts: [{ text: ex.completion }] },
          ],
        })
      )
      .join('\n');

    const blob = new Blob([jsonl], { type: 'application/jsonl' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `forgecode-dataset-${dsVersion}.jsonl`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
            Persistent Memory & Evaluation Pipeline
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage long-term coding preferences, verified feedback lessons, and consent-gated fine-tuning datasets.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 shrink-0 self-start sm:self-auto">
          {([
            { id: 'memories', label: `Memories (${memories.length})` },
            { id: 'feedback', label: `Feedback (${lessons.length})` },
            { id: 'finetune', label: `Fine-Tune Dataset (${trainingExamples.length})` },
          ] as const).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                tab === item.id
                  ? 'bg-white dark:bg-[#141C2B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'memories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form onSubmit={handleMemorySubmit} className="lg:col-span-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Store Engineering Memory
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Saved memories are injected into prompt context on future coding sessions. They guide context retrieval and do not modify base model weights.
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="mem-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Category
                </label>
                <select
                  id="mem-category"
                  value={memCategory}
                  onChange={(e) => setMemCategory(e.target.value as MemoryItem['category'])}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                >
                  <option value="preference">Coding Preference</option>
                  <option value="architecture">Architecture Decision</option>
                  <option value="convention">Convention</option>
                  <option value="decision">Project Decision</option>
                  <option value="solution">Approved Solution</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="mem-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Language Scope
                </label>
                <input
                  id="mem-lang"
                  type="text"
                  value={memLanguage}
                  onChange={(e) => setMemLanguage(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="mem-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Title
              </label>
              <input
                id="mem-title"
                type="text"
                value={memTitle}
                onChange={(e) => setMemTitle(e.target.value)}
                placeholder="e.g. Prefer explicit error types over thrown strings"
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="mem-content" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Rule or Context
              </label>
              <textarea
                id="mem-content"
                rows={4}
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                placeholder="Describe the preference, architectural invariant, or approved solution pattern..."
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Plus className="w-4 h-4" />
              <span>Save Memory</span>
            </button>
          </form>

          <div className="lg:col-span-7 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827]">
            {memories.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">No memories stored yet.</p>
            ) : (
              memories.map((mem) => (
                <div key={mem.id} className="p-4 flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {mem.title}
                    </h3>
                    <div className="text-xs text-slate-500">
                      {mem.category} · {mem.language}
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed pt-1">
                      {mem.content}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteMemory(mem.id)}
                    aria-label={`Delete memory ${mem.title}`}
                    className="p-1.5 rounded text-slate-400 hover:text-red-500 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'feedback' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form onSubmit={handleFeedbackSubmit} className="lg:col-span-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Record Task Outcome & Lesson
            </h2>
            <div className="space-y-1">
              <label htmlFor="fb-task" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Task Summary
              </label>
              <input
                id="fb-task"
                type="text"
                value={fbTask}
                onChange={(e) => setFbTask(e.target.value)}
                required
                placeholder="e.g. Fix race condition in token bucket refill"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="fb-outcome" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Outcome
              </label>
              <select
                id="fb-outcome"
                value={fbOutcome}
                onChange={(e) => setFbOutcome(e.target.value as FeedbackLesson['outcome'])}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
              >
                <option value="passed">Verified Pass</option>
                <option value="corrected">Corrected After User Feedback</option>
                <option value="failed">Failed Attempt</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="fb-worked" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                What Worked
              </label>
              <input
                id="fb-worked"
                type="text"
                value={fbWorked}
                onChange={(e) => setFbWorked(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="fb-failed" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                What Failed / Correction
              </label>
              <input
                id="fb-failed"
                type="text"
                value={fbFailed}
                onChange={(e) => setFbFailed(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="fb-lesson" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Actionable Lesson for Future Tasks
              </label>
              <textarea
                id="fb-lesson"
                rows={3}
                value={fbLesson}
                onChange={(e) => setFbLesson(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Plus className="w-4 h-4" />
              <span>Record Lesson</span>
            </button>
          </form>

          <div className="lg:col-span-7 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827]">
            {lessons.map((item) => (
              <div key={item.id} className="p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.taskSummary}
                  </h3>
                  <span className="text-xs font-mono text-slate-500 uppercase shrink-0">
                    {item.outcome}
                  </span>
                </div>
                {item.whatWorked && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Worked: {item.whatWorked}
                  </p>
                )}
                {item.whatFailed && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Correction: {item.whatFailed}
                  </p>
                )}
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200 pt-1">
                  Lesson: {item.lesson}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'finetune' && (
        <div className="space-y-6">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Consent-Gated Supervised Fine-Tuning Dataset Pipeline
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Private conversations are never automatically added. Only explicitly approved, evaluated examples are exported to versioned JSONL for external model fine-tuning jobs.
              </p>
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={fineTuningConsent}
                  onChange={(e) => onToggleConsent(e.target.checked)}
                  className="rounded accent-blue-600"
                />
                <span>Opt-in Dataset Consent</span>
              </label>
              <button
                type="button"
                onClick={exportApprovedJsonl}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Approved JSONL</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <form onSubmit={handleTrainingSubmit} className="lg:col-span-5 space-y-4">
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label htmlFor="ds-version" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Version
                  </label>
                  <input
                    id="ds-version"
                    type="text"
                    value={dsVersion}
                    onChange={(e) => setDsVersion(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="ds-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Language
                  </label>
                  <input
                    id="ds-lang"
                    type="text"
                    value={dsLang}
                    onChange={(e) => setDsLang(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="ds-score" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Eval (0–100)
                  </label>
                  <input
                    id="ds-score"
                    type="number"
                    min={0}
                    max={100}
                    value={dsScore}
                    onChange={(e) => setDsScore(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="ds-prompt" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Validated Input Prompt
                </label>
                <textarea
                  id="ds-prompt"
                  rows={3}
                  value={dsPrompt}
                  onChange={(e) => setDsPrompt(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="ds-completion" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Verified Target Solution
                </label>
                <textarea
                  id="ds-completion"
                  rows={4}
                  value={dsCompletion}
                  onChange={(e) => setDsCompletion(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                />
              </div>

              {dsError && <p className="text-xs text-red-500">{dsError}</p>}

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Plus className="w-4 h-4" />
                <span>Add Candidate Example</span>
              </button>
            </form>

            <div className="lg:col-span-7 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827]">
              {trainingExamples.map((ex) => (
                <div key={ex.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-4 text-xs">
                    <span className="font-mono text-slate-500 tabular-nums">
                      {ex.datasetVersion} · {ex.language} · Eval {ex.evalScore}/100 ·{' '}
                      {ex.approved ? 'APPROVED' : 'PENDING REVIEW'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onToggleExampleApproval(ex.id, !ex.approved)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                    >
                      {ex.approved ? (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Rollback</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    {ex.prompt}
                  </p>
                  <p className="text-xs font-mono text-slate-600 dark:text-slate-400">
                    {ex.completion}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
