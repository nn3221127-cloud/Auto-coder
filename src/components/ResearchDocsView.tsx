import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Globe,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import { isSafeHttpUrl, type GroundingSource } from '../utils/types';
import { SafeMarkdown } from './SafeMarkdown';

type ResearchSection = 'docs' | 'deep-research' | 'grounding';

interface ResearchState {
  id: string;
  status: string;
  output: string;
  thoughts: string[];
  searchQueries: string[];
  error: string | null;
}

export function ResearchDocsView() {
  const [section, setSection] = useState<ResearchSection>('docs');

  // 1. Document & File Analysis (gemini-4-hydrogen)
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docQuestion, setDocQuestion] = useState(
    'Summarize the key points, extract structured technical data, and list actionable engineering requirements.'
  );
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docResult, setDocResult] = useState<{
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    analysis: string;
  } | null>(null);

  // 2. Deep Research Agent (deep-research-preview-04-2026)
  const [researchPrompt, setResearchPrompt] = useState('');
  const [collaborativePlanning, setCollaborativePlanning] = useState(true);
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [researchState, setResearchState] = useState<ResearchState | null>(null);
  const [refinementInput, setRefinementInput] = useState('');
  const pollTimerRef = useRef<number | null>(null);

  // 3. Google Search & Maps Grounding (gemini-4-hydrogen)
  const [groundingProvider, setGroundingProvider] = useState<'search' | 'maps'>('search');
  const [groundingQuery, setGroundingQuery] = useState('');
  const [useGeolocation, setUseGeolocation] = useState(true);
  const [groundingLoading, setGroundingLoading] = useState(false);
  const [groundingError, setGroundingError] = useState<string | null>(null);
  const [groundingResult, setGroundingResult] = useState<{
    text: string;
    sources: GroundingSource[];
    provider: 'search' | 'maps';
  } | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        window.clearTimeout(pollTimerRef.current);
      }
    };
  }, []);

  const handleAnalyzeDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) {
      setDocError('Select a PDF, DOCX, XLSX, PPTX, or text file first.');
      return;
    }
    setDocLoading(true);
    setDocError(null);

    try {
      const formData = new FormData();
      formData.append('file', docFile);
      formData.append('question', docQuestion.trim());

      const res = await fetch('/api/ai/analyze-doc', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Document analysis failed');
      setDocResult(data);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Document analysis failed');
    } finally {
      setDocLoading(false);
    }
  };

  const pollResearchInteraction = (interactionId: string) => {
    const poll = async () => {
      try {
        const res = await fetch(`/api/research/${encodeURIComponent(interactionId)}`);
        const data = await res.json();
        if (!res.ok) {
          setResearchError(data.error || 'Failed to poll research status.');
          setResearchBusy(false);
          return;
        }
        setResearchState(data);
        if (data.status === 'completed' || data.status === 'failed') {
          setResearchBusy(false);
          if (data.error) setResearchError(data.error);
          return;
        }
        pollTimerRef.current = window.setTimeout(poll, 5000);
      } catch (err) {
        setResearchError(err instanceof Error ? err.message : 'Polling interrupted.');
        setResearchBusy(false);
      }
    };
    pollTimerRef.current = window.setTimeout(poll, 3500);
  };

  const startDeepResearch = async (
    promptText: string,
    collab: boolean,
    previousInteractionId?: string
  ) => {
    if (!promptText.trim()) return;
    if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);

    setResearchBusy(true);
    setResearchError(null);

    try {
      const res = await fetch('/api/research/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptText.trim(),
          collaborativePlanning: collab,
          previousInteractionId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Deep Research failed to start.');

      setResearchState(data);
      if (data.status === 'completed' || data.status === 'failed') {
        setResearchBusy(false);
      } else if (data.id) {
        pollResearchInteraction(data.id);
      }
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Failed to start Deep Research.');
      setResearchBusy(false);
    }
  };

  const runGroundingSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groundingQuery.trim()) return;
    setGroundingLoading(true);
    setGroundingError(null);

    try {
      let location: { latitude: number; longitude: number } | undefined;
      if (groundingProvider === 'maps' && useGeolocation && navigator.geolocation) {
        location = await new Promise((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
            () => resolve(undefined),
            { timeout: 3000 }
          );
        });
      }

      const res = await fetch('/api/ai/grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: groundingQuery.trim(),
          provider: groundingProvider,
          location,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Grounding search failed.');
      setGroundingResult(data);
    } catch (err) {
      setGroundingError(err instanceof Error ? err.message : 'Grounding request failed.');
    } finally {
      setGroundingLoading(false);
    }
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
            Research & Document Intelligence
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Analyze technical specifications, launch autonomous deep web research, and query live Search and Maps grounding.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 shrink-0 self-start sm:self-auto">
          {([
            { id: 'docs', label: 'Analyze Docs' },
            { id: 'deep-research', label: 'Deep Research' },
            { id: 'grounding', label: 'Search & Maps' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                section === tab.id
                  ? 'bg-white dark:bg-[#141C2B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {section === 'docs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form onSubmit={handleAnalyzeDocument} className="lg:col-span-5 space-y-5">
            <div className="space-y-1.5">
              <label htmlFor="doc-upload" className="block text-sm font-medium text-slate-900 dark:text-slate-100">
                Upload Technical Document
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Supports PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), Markdown, CSV, and JSON (up to 15 MB) via Gemini 4 Hydrogen.
              </p>
              <label
                htmlFor="doc-upload"
                className="mt-2 flex flex-col items-center justify-center gap-2 p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:border-blue-500 transition-colors cursor-pointer text-center"
              >
                <Upload className="w-6 h-6 text-slate-400" />
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  {docFile ? docFile.name : 'Choose a file to inspect'}
                </span>
                <span className="text-xs text-slate-500">
                  {docFile
                    ? `${(docFile.size / 1024).toFixed(1)} KB · ${docFile.type || 'document'}`
                    : '.pdf, .docx, .xlsx, .pptx, .txt, .md, .json'}
                </span>
                <input
                  id="doc-upload"
                  type="file"
                  accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.json,image/*"
                  onChange={(e) => {
                    setDocFile(e.target.files?.[0] ?? null);
                    setDocError(null);
                  }}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="doc-question" className="block text-sm font-medium text-slate-900 dark:text-slate-100">
                Analysis Prompt or Question
              </label>
              <textarea
                id="doc-question"
                rows={4}
                value={docQuestion}
                onChange={(e) => setDocQuestion(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            {docError && (
              <p className="text-xs text-red-600 dark:text-red-400">{docError}</p>
            )}

            <button
              type="submit"
              disabled={docLoading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
            >
              {docLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              <span>{docLoading ? 'Analyzing Document...' : 'Analyze Document'}</span>
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 min-h-[360px]">
            {!docResult ? (
              <div className="h-full flex flex-col justify-center items-center text-center space-y-2 py-12">
                <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Grounded Document Output
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                  Upload a specification, architecture deck, spreadsheet, or PDF report to extract structured data and grounded answers.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                    {docResult.fileName}
                  </h2>
                  <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {docResult.mimeType} · {(docResult.sizeBytes / 1024).toFixed(1)} KB · Gemini 4 Hydrogen
                  </p>
                </div>
                <SafeMarkdown content={docResult.analysis} />
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'deep-research' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void startDeepResearch(researchPrompt, collaborativePlanning);
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <label htmlFor="deep-research-topic" className="block text-sm font-medium text-slate-900 dark:text-slate-100">
                  Autonomous Deep Research Topic
                </label>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Runs the Gemini Deep Research agent (<code className="font-mono">deep-research-preview-04-2026</code>) in background mode with live thought summaries and cited synthesis.
                </p>
                <textarea
                  id="deep-research-topic"
                  rows={4}
                  value={researchPrompt}
                  onChange={(e) => setResearchPrompt(e.target.value)}
                  placeholder="Compare PostgreSQL pgvector HNSW vs DiskANN indexing trade-offs for 10M code embeddings."
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={collaborativePlanning}
                  onChange={(e) => setCollaborativePlanning(e.target.checked)}
                  className="rounded accent-blue-600"
                />
                <span>Review & approve research plan before execution</span>
              </label>

              {researchError && (
                <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                  {researchError}
                </div>
              )}

              <button
                type="submit"
                disabled={researchBusy || !researchPrompt.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
              >
                {researchBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{researchBusy ? 'Research Running...' : 'Start Deep Research'}</span>
              </button>
            </form>

            {researchState && researchState.status === 'completed' && researchState.id && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Plan Approval / Follow-Up Continuation
                </h3>
                <input
                  type="text"
                  value={refinementInput}
                  onChange={(e) => setRefinementInput(e.target.value)}
                  placeholder="Refine focus or ask a follow-up question..."
                  aria-label="Follow-up instruction for research agent"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={researchBusy}
                    onClick={() =>
                      void startDeepResearch(
                        refinementInput.trim() || 'Plan looks good, proceed with full research.',
                        false,
                        researchState.id
                      )
                    }
                    className="flex-1 px-3 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                  >
                    Approve & Execute Full Report
                  </button>
                  <button
                    type="button"
                    disabled={researchBusy || !refinementInput.trim()}
                    onClick={() => {
                      const nextText = refinementInput.trim();
                      setRefinementInput('');
                      void startDeepResearch(nextText, true, researchState.id);
                    }}
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40"
                  >
                    Refine Plan
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 min-h-[380px] space-y-5">
            {!researchState ? (
              <div className="h-full flex flex-col justify-center items-center text-center space-y-2 py-12">
                <Search className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Live Research Progress & Report
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                  Submit a technical research question to view live agent reasoning thoughts, executed web queries, and the synthesized report.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 text-xs">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    Status: {researchState.status}
                  </span>
                  <span className="font-mono text-slate-500 truncate max-w-[220px]">
                    ID: {researchState.id}
                  </span>
                </div>

                {researchState.thoughts.length > 0 && (
                  <div className="space-y-1.5 border-b border-slate-200 dark:border-slate-800 pb-4">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Reasoning Trace ({researchState.thoughts.length})
                    </h3>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                      {researchState.thoughts.map((t, i) => (
                        <li key={i}>• {t}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {researchState.searchQueries.length > 0 && (
                  <div className="space-y-1.5 border-b border-slate-200 dark:border-slate-800 pb-4">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Search Queries Executed
                    </h3>
                    <p className="text-xs font-mono text-slate-500">
                      {researchState.searchQueries.join(' · ')}
                    </p>
                  </div>
                )}

                {researchState.output ? (
                  <SafeMarkdown content={researchState.output} />
                ) : (
                  <p className="text-xs text-slate-500">Waiting for synthesized research output...</p>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {section === 'grounding' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form onSubmit={runGroundingSearch} className="lg:col-span-5 space-y-5">
            <div className="space-y-2">
              <span className="block text-sm font-medium text-slate-900 dark:text-slate-100">
                Grounding Data Source (Gemini 4 Hydrogen)
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGroundingProvider('search')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium rounded-lg border transition-colors ${
                    groundingProvider === 'search'
                      ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Globe className="w-4 h-4" />
                  <span>Google Search</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGroundingProvider('maps')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium rounded-lg border transition-colors ${
                    groundingProvider === 'maps'
                      ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <MapPin className="w-4 h-4" />
                  <span>Google Maps</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="grounding-query" className="block text-sm font-medium text-slate-900 dark:text-slate-100">
                {groundingProvider === 'search'
                  ? 'Web Documentation & Release Query'
                  : 'Tech Hubs, Data Centers & Local Places Query'}
              </label>
              <textarea
                id="grounding-query"
                rows={4}
                value={groundingQuery}
                onChange={(e) => setGroundingQuery(e.target.value)}
                placeholder={
                  groundingProvider === 'search'
                    ? 'What are the latest TypeScript 5.8 compiler features and breaking changes?'
                    : 'Find top developer coworking spaces and electronics supply shops near San Francisco SoMa.'
                }
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
              />
            </div>

            {groundingProvider === 'maps' && (
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useGeolocation}
                  onChange={(e) => setUseGeolocation(e.target.checked)}
                  className="rounded accent-blue-600"
                />
                <span>Include browser geolocation coordinates when permitted</span>
              </label>
            )}

            {groundingError && <p className="text-xs text-red-500">{groundingError}</p>}

            <button
              type="submit"
              disabled={groundingLoading || !groundingQuery.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
            >
              {groundingLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>{groundingLoading ? 'Querying Live Data...' : 'Run Grounded Query'}</span>
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 min-h-[360px] space-y-5">
            {!groundingResult ? (
              <div className="h-full flex flex-col justify-center items-center text-center space-y-2 py-12">
                <Globe className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Live Grounded Findings & Citations
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                  Query up-to-date Google Search pages or Google Maps places with verified source links and review snippets.
                </p>
              </div>
            ) : (
              <>
                <SafeMarkdown content={groundingResult.text} />

                {groundingResult.sources.length > 0 && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {groundingResult.provider === 'maps' ? 'Google Maps Places & Links' : 'Web Citations'}
                    </h3>
                    <ul className="space-y-2">
                      {groundingResult.sources
                        .filter((s) => isSafeHttpUrl(s.uri))
                        .map((src, idx) => (
                          <li key={`${src.uri}-${idx}`} className="text-xs space-y-0.5">
                            <a
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                            >
                              {src.type === 'maps' ? (
                                <MapPin className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <Globe className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{src.title}</span>
                            </a>
                            {src.snippets && src.snippets.length > 0 && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-5">
                                {src.snippets.join(' — ')}
                              </p>
                            )}
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
