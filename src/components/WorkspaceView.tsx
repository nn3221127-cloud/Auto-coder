import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  FolderPlus,
  GitBranch,
  Globe,
  Loader2,
  MapPin,
  Play,
  Plus,
  Save,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  Volume2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { indexCodebase } from '../utils/codebaseIntel';
import {
  detectLanguageFromPath,
  isSafeHttpUrl,
  isValidVirtualPath,
  type AgentPersona,
  type AuditEntry,
  type ChatMessage,
  type FeedbackLesson,
  type GeminiCodingModel,
  type MemoryItem,
  type ProposedPatch,
  type SandboxExecutionResult,
  type SandboxTestReport,
  type WorkspaceFile,
  type WorkspaceProject,
  type WorkspaceSettings,
} from '../utils/types';
import { SafeMarkdown } from './SafeMarkdown';

interface WorkspaceViewProps {
  projects: WorkspaceProject[];
  activeProject: WorkspaceProject;
  onSelectProject: (projectId: number) => void;
  onCreateProject: (input: { name: string; description: string; primaryLanguage: string }) => Promise<void>;
  onSaveFile: (file: WorkspaceFile) => Promise<void>;
  onDeleteFile: (filePath: string) => Promise<void>;
  messages: ChatMessage[];
  onAppendMessages: (newMessages: ChatMessage[]) => Promise<void>;
  memories: MemoryItem[];
  lessons: FeedbackLesson[];
  onLogFeedbackLesson: (lesson: {
    taskSummary: string;
    outcome: 'passed' | 'failed' | 'corrected';
    whatWorked: string;
    whatFailed: string;
    lesson: string;
  }) => Promise<void>;
  auditLogs: AuditEntry[];
  onRecordAudit: (entry: {
    action: string;
    target: string;
    status: 'allowed' | 'blocked' | 'verified' | 'error';
    details: string;
  }) => Promise<void>;
  settings: WorkspaceSettings;
}

type LeftTab = 'files' | 'index' | 'semantic';
type BottomTab = 'terminal' | 'tests' | 'diagnostics' | 'audit';
type MobilePane = 'files' | 'editor' | 'agent';

interface SemanticMatch {
  path: string;
  language: string;
  preview: string;
  similarity: number;
}

export function WorkspaceView({
  projects,
  activeProject,
  onSelectProject,
  onCreateProject,
  onSaveFile,
  onDeleteFile,
  messages,
  onAppendMessages,
  memories,
  lessons,
  onLogFeedbackLesson,
  auditLogs,
  onRecordAudit,
  settings,
}: WorkspaceViewProps) {
  const [leftTab, setLeftTab] = useState<LeftTab>('files');
  const [bottomTab, setBottomTab] = useState<BottomTab>('terminal');
  const [mobilePane, setMobilePane] = useState<MobilePane>('editor');

  const [activeFilePath, setActiveFilePath] = useState<string>(
    activeProject.files[0]?.path ?? ''
  );
  const [draftContent, setDraftContent] = useState<string>(
    activeProject.files[0]?.content ?? ''
  );
  const [isDirty, setIsDirty] = useState(false);

  // New file & new project state
  const [showNewFile, setShowNewFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [newFileError, setNewFileError] = useState<string | null>(null);

  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [newProjLang, setNewProjLang] = useState('typescript');

  const [pendingDeletePath, setPendingDeletePath] = useState<string | null>(null);

  // Sandbox execution & test state
  const [terminalLines, setTerminalLines] = useState<Array<{ kind: 'cmd' | 'out' | 'err'; text: string }>>([
    {
      kind: 'out',
      text: 'ForgeCode isolated sandbox ready. Type "help", "ls", "run <file>", "test", or "audit".',
    },
  ]);
  const [terminalCmd, setTerminalCmd] = useState('');
  const [runningSandbox, setRunningSandbox] = useState(false);
  const [testReport, setTestReport] = useState<SandboxTestReport | null>(null);

  // Semantic search (gemini-embedding-2)
  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticMedia, setSemanticMedia] = useState<File | null>(null);
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [semanticError, setSemanticError] = useState<string | null>(null);
  const [semanticMatches, setSemanticMatches] = useState<SemanticMatch[]>([]);

  // AI Agent & Chatbot state
  const [agentMode, setAgentMode] = useState<'autonomous' | 'chat'>('chat');
  const [selectedModel, setSelectedModel] = useState<GeminiCodingModel>(settings.defaultModel);
  const [persona, setPersona] = useState<AgentPersona>('principal-architect');
  const [highThinking, setHighThinking] = useState<boolean>(settings.highThinkingDefault);
  const [grounding, setGrounding] = useState<'none' | 'search' | 'maps'>('none');
  const [promptInput, setPromptInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  // Sync active file when switching projects
  const currentFile = useMemo(() => {
    const found = activeProject.files.find((f) => f.path === activeFilePath);
    return found ?? activeProject.files[0] ?? null;
  }, [activeProject.files, activeFilePath]);

  const effectiveContent = currentFile
    ? isDirty && currentFile.path === activeFilePath
      ? draftContent
      : currentFile.content
    : '';

  const effectiveFiles = useMemo(() => {
    if (!currentFile || !isDirty) return activeProject.files;
    return activeProject.files.map((f) =>
      f.path === currentFile.path ? { ...f, content: draftContent } : f
    );
  }, [activeProject.files, currentFile, draftContent, isDirty]);

  const codebaseIndex = useMemo(() => indexCodebase(effectiveFiles), [effectiveFiles]);

  const selectFile = (path: string) => {
    const file = activeProject.files.find((f) => f.path === path);
    if (!file) return;
    setActiveFilePath(file.path);
    setDraftContent(file.content);
    setIsDirty(false);
    setMobilePane('editor');
  };

  const handleSaveCurrentFile = async () => {
    if (!currentFile) return;
    await onSaveFile({
      ...currentFile,
      content: effectiveContent,
    });
    setIsDirty(false);
    setTerminalLines((prev) => [...prev, { kind: 'out', text: `Saved ${currentFile.path}` }]);
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewFileError(null);
    const trimmed = newFilePath.trim();
    if (!isValidVirtualPath(trimmed)) {
      setNewFileError('Use a valid relative path like src/utils/parser.ts (no leading / or ..).');
      return;
    }
    if (activeProject.files.some((f) => f.path === trimmed)) {
      setNewFileError('A file with that path already exists.');
      return;
    }
    const language = detectLanguageFromPath(trimmed);
    const starter =
      language === 'typescript'
        ? `export function execute(input: string): string {\n  return input.trim();\n}\n`
        : language === 'python'
          ? `def main():\n    print("Ready")\n`
          : '';

    await onSaveFile({ path: trimmed, language, content: starter });
    setActiveFilePath(trimmed);
    setDraftContent(starter);
    setIsDirty(false);
    setNewFilePath('');
    setShowNewFile(false);
    await onRecordAudit({
      action: 'file.create',
      target: trimmed,
      status: 'allowed',
      details: `Created ${language} source file`,
    });
  };

  const confirmDeleteFile = async (filePath: string) => {
    await onDeleteFile(filePath);
    setPendingDeletePath(null);
    if (activeFilePath === filePath) {
      const remaining = activeProject.files.filter((f) => f.path !== filePath);
      if (remaining[0]) {
        setActiveFilePath(remaining[0].path);
        setDraftContent(remaining[0].content);
        setIsDirty(false);
      } else {
        setActiveFilePath('');
        setDraftContent('');
      }
    }
  };

  const handleCreateProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    await onCreateProject({
      name: newProjName.trim(),
      description: newProjDesc.trim() || 'Autonomous engineering workspace repository.',
      primaryLanguage: newProjLang,
    });
    setNewProjName('');
    setNewProjDesc('');
    setShowNewProject(false);
  };

  const runFileInSandbox = async (targetPath?: string) => {
    const entryPath = targetPath ?? currentFile?.path;
    if (!entryPath) return;

    setRunningSandbox(true);
    setBottomTab('terminal');
    setTerminalLines((prev) => [...prev, { kind: 'cmd', text: `$ sandbox run ${entryPath}` }]);

    try {
      const res = await fetch('/api/sandbox/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: effectiveFiles,
          entryPath,
          timeoutMs: settings.sandboxTimeoutMs,
        }),
      });
      const data = (await res.json()) as SandboxExecutionResult;
      const lines: Array<{ kind: 'out' | 'err'; text: string }> = [];
      for (const out of data.stdout ?? []) {
        lines.push({ kind: 'out', text: out });
      }
      for (const err of data.stderr ?? []) {
        lines.push({ kind: 'err', text: err });
      }
      lines.push({
        kind: data.success ? 'out' : 'err',
        text: `[${data.runtime}] exit ${data.exitCode} in ${data.durationMs}ms`,
      });
      setTerminalLines((prev) => [...prev, ...lines]);
      await onRecordAudit({
        action: 'sandbox.run',
        target: entryPath,
        status: data.success ? 'verified' : 'error',
        details: `Exit ${data.exitCode} (${data.durationMs}ms)`,
      });
    } catch (err) {
      setTerminalLines((prev) => [
        ...prev,
        { kind: 'err', text: err instanceof Error ? err.message : 'Sandbox request failed' },
      ]);
    } finally {
      setRunningSandbox(false);
    }
  };

  const runTestsInSandbox = async () => {
    setRunningSandbox(true);
    setBottomTab('tests');
    setTerminalLines((prev) => [...prev, { kind: 'cmd', text: '$ sandbox test --all' }]);

    try {
      const res = await fetch('/api/sandbox/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: effectiveFiles,
          timeoutMs: settings.sandboxTimeoutMs,
        }),
      });
      const report = (await res.json()) as SandboxTestReport;
      setTestReport(report);
      setTerminalLines((prev) => [
        ...prev,
        {
          kind: report.failed === 0 ? 'out' : 'err',
          text: `Test summary: ${report.passed}/${report.total} passed, ${report.failed} failed (${report.durationMs}ms)`,
        },
      ]);
      await onRecordAudit({
        action: 'sandbox.test',
        target: activeProject.name,
        status: report.failed === 0 ? 'verified' : 'error',
        details: `${report.passed}/${report.total} passing tests`,
      });
    } catch (err) {
      setTerminalLines((prev) => [
        ...prev,
        { kind: 'err', text: err instanceof Error ? err.message : 'Test runner failed' },
      ]);
    } finally {
      setRunningSandbox(false);
    }
  };

  const handleTerminalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = terminalCmd.trim();
    if (!raw) return;
    setTerminalCmd('');

    const parts = raw.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const arg = parts[1];

    if (cmd === 'clear') {
      setTerminalLines([]);
      return;
    }
    if (cmd === 'help') {
      setTerminalLines((prev) => [
        ...prev,
        { kind: 'cmd', text: `$ ${raw}` },
        { kind: 'out', text: 'Commands: ls, cat <path>, run <path>, test, audit, clear' },
      ]);
      return;
    }
    if (cmd === 'ls') {
      setTerminalLines((prev) => [
        ...prev,
        { kind: 'cmd', text: `$ ${raw}` },
        ...effectiveFiles.map((f) => ({ kind: 'out' as const, text: `${f.path} (${f.language})` })),
      ]);
      return;
    }
    if (cmd === 'cat' && arg) {
      const file = effectiveFiles.find((f) => f.path === arg);
      setTerminalLines((prev) => [
        ...prev,
        { kind: 'cmd', text: `$ ${raw}` },
        file
          ? { kind: 'out', text: file.content }
          : { kind: 'err', text: `File not found: ${arg}` },
      ]);
      return;
    }
    if (cmd === 'run' || cmd === 'node') {
      await runFileInSandbox(arg || currentFile?.path);
      return;
    }
    if (cmd === 'test') {
      await runTestsInSandbox();
      return;
    }
    if (cmd === 'audit') {
      setBottomTab('diagnostics');
      setTerminalLines((prev) => [
        ...prev,
        { kind: 'cmd', text: `$ ${raw}` },
        { kind: 'out', text: `Static audit complete: ${codebaseIndex.diagnostics.length} finding(s).` },
      ]);
      return;
    }

    setTerminalLines((prev) => [
      ...prev,
      { kind: 'cmd', text: `$ ${raw}` },
      {
        kind: 'err',
        text: `Command "${cmd}" is blocked by sandbox policy. Supported safe commands: help, ls, cat, run, test, audit, clear.`,
      },
    ]);
    await onRecordAudit({
      action: 'terminal.blocked',
      target: raw,
      status: 'blocked',
      details: 'Restricted shell command prevented by sandbox policy',
    });
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!semanticQuery.trim() && !semanticMedia) return;
    setSemanticLoading(true);
    setSemanticError(null);

    try {
      const formData = new FormData();
      formData.append('query', semanticQuery.trim());
      formData.append('files', JSON.stringify(effectiveFiles));
      if (semanticMedia) {
        formData.append('media', semanticMedia);
      }

      const res = await fetch('/api/ai/embed-search', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Semantic search failed');
      }
      setSemanticMatches(data.matches ?? []);
    } catch (err) {
      setSemanticError(err instanceof Error ? err.message : 'Semantic search failed');
    } finally {
      setSemanticLoading(false);
    }
  };

  const resolveOptionalLocation = (): Promise<{ latitude: number; longitude: number } | undefined> => {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        resolve(undefined);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          }),
        () => resolve(undefined),
        { timeout: 3000 }
      );
    });
  };

  const handleSendAgentPrompt = async (customPrompt?: string, forceMode?: 'autonomous' | 'chat') => {
    const text = (customPrompt ?? promptInput).trim();
    if (!text || aiBusy) return;
    const modeToUse = forceMode ?? agentMode;

    setAiBusy(true);
    setAiError(null);
    if (!customPrompt) setPromptInput('');

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      model: selectedModel,
      mode: modeToUse === 'autonomous' ? 'autonomous' : grounding === 'none' ? 'chat' : grounding,
      createdAt: new Date().toISOString(),
    };

    try {
      if (modeToUse === 'autonomous') {
        const res = await fetch('/api/ai/autonomous', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            instruction: text,
            model: selectedModel,
            highThinking,
            files: effectiveFiles,
            memories: memories.map((m) => ({ category: m.category, title: m.title, content: m.content })),
            lessons: lessons.map((l) => ({ taskSummary: l.taskSummary, lesson: l.lesson })),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Autonomous workflow failed');

        if (data.verification) {
          setTestReport(data.verification);
        }

        const formattedBody = [
          data.summary,
          '',
          data.securityReview ? `**Security Review:** ${data.securityReview}` : '',
          data.performanceReview ? `**Performance Review:** ${data.performanceReview}` : '',
          data.verification
            ? `**Sandbox Test Verification:** ${data.verification.passed}/${data.verification.total} passing (${data.verification.failed} failed)`
            : '',
        ]
          .filter(Boolean)
          .join('\n');

        const assistantMsg: ChatMessage = {
          id: `asst-${Date.now()}`,
          role: 'assistant',
          content: formattedBody,
          model: data.model ?? selectedModel,
          mode: 'autonomous',
          createdAt: new Date().toISOString(),
          patches: data.patches ?? [],
          stages: data.stages ?? [],
          thinkingUsed: Boolean(data.thinkingUsed),
        };
        await onAppendMessages([userMsg, assistantMsg]);
      } else {
        const location = grounding === 'maps' ? await resolveOptionalLocation() : undefined;
        const historyPayload = [...messages.slice(-10), userMsg].map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: historyPayload,
            model: selectedModel,
            persona,
            highThinking,
            grounding,
            location,
            files: effectiveFiles,
            memories: memories.map((m) => ({ category: m.category, title: m.title, content: m.content })),
            lessons: lessons.map((l) => ({ taskSummary: l.taskSummary, lesson: l.lesson })),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Chat request failed');

        const assistantMsg: ChatMessage = {
          id: `asst-${Date.now()}`,
          role: 'assistant',
          content: data.text ?? '',
          model: data.model ?? selectedModel,
          mode: grounding === 'none' ? 'chat' : grounding,
          createdAt: new Date().toISOString(),
          sources: data.sources ?? [],
          thinkingUsed: Boolean(data.thinkingUsed),
        };
        await onAppendMessages([userMsg, assistantMsg]);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setAiBusy(false);
    }
  };

  const applyPatch = async (patch: ProposedPatch) => {
    if (!isValidVirtualPath(patch.path)) return;
    if (patch.action === 'delete') {
      await onDeleteFile(patch.path);
    } else {
      await onSaveFile({
        path: patch.path,
        language: patch.language || detectLanguageFromPath(patch.path),
        content: patch.content,
      });
      setActiveFilePath(patch.path);
      setDraftContent(patch.content);
      setIsDirty(false);
    }
    setTerminalLines((prev) => [
      ...prev,
      { kind: 'out', text: `Applied ${patch.action} patch to ${patch.path}` },
    ]);
    await onRecordAudit({
      action: `patch.${patch.action}`,
      target: patch.path,
      status: 'allowed',
      details: patch.rationale,
    });
  };

  const speakMessage = async (msg: ChatMessage) => {
    if (speakingMessageId === msg.id) {
      audioRef.current?.pause();
      setSpeakingMessageId(null);
      return;
    }
    setSpeakingMessageId(msg.id);
    try {
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'single',
          text: msg.content.replace(/```[\s\S]*?```/g, 'See code snippet in workspace.').slice(0, 1800),
          voiceName: 'Kore',
          style: 'Clear, concise technical engineering narration',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'TTS synthesis failed');
      const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setSpeakingMessageId(null);
      audio.onerror = () => setSpeakingMessageId(null);
      await audio.play();
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Audio playback failed');
      setSpeakingMessageId(null);
    }
  };

  const lineCount = effectiveContent ? effectiveContent.split('\n').length : 0;
  const byteSize = new Blob([effectiveContent]).size;

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)] overflow-hidden">
      {/* Mobile pane selector */}
      <div className="lg:hidden flex items-center border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F1522] px-3 py-1.5 gap-1">
        {(['files', 'editor', 'agent'] as MobilePane[]).map((pane) => (
          <button
            key={pane}
            type="button"
            onClick={() => setMobilePane(pane)}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
              mobilePane === pane
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {pane === 'files' ? 'Explorer' : pane === 'editor' ? 'Editor & Run' : 'AI Engineer'}
          </button>
        ))}
      </div>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT SIDEBAR: Project Explorer, Codebase Index & Semantic Search */}
        <aside
          aria-label="Repository Explorer"
          className={`${
            mobilePane === 'files' ? 'flex w-full' : 'hidden'
          } lg:flex lg:w-64 xl:w-72 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1420] min-h-0`}
        >
          {/* Project Switcher */}
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="project-switcher" className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Repository
              </label>
              <button
                type="button"
                onClick={() => setShowNewProject((v) => !v)}
                aria-label="Create new repository"
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>New</span>
              </button>
            </div>
            <select
              id="project-switcher"
              value={activeProject.id}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                onSelectProject(nextId);
                const nextProj = projects.find((p) => p.id === nextId);
                if (nextProj?.files[0]) {
                  setActiveFilePath(nextProj.files[0].path);
                  setDraftContent(nextProj.files[0].content);
                  setIsDirty(false);
                }
              }}
              className="w-full px-2.5 py-1.5 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141C2B] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            {showNewProject && (
              <form
                onSubmit={handleCreateProjectSubmit}
                className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141C2B] space-y-2"
              >
                <input
                  type="text"
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="Project name (e.g. billing-api)"
                  aria-label="New project name"
                  required
                  className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={newProjDesc}
                  onChange={(e) => setNewProjDesc(e.target.value)}
                  placeholder="Short description"
                  aria-label="New project description"
                  className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
                <select
                  value={newProjLang}
                  onChange={(e) => setNewProjLang(e.target.value)}
                  aria-label="Primary programming language"
                  className="w-full px-2 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                >
                  <option value="typescript">TypeScript</option>
                  <option value="python">Python</option>
                  <option value="rust">Rust</option>
                  <option value="go">Go</option>
                  <option value="java">Java</option>
                  <option value="cpp">C++</option>
                  <option value="sql">SQL</option>
                  <option value="php">PHP</option>
                </select>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewProject(false)}
                    className="px-2.5 py-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1 text-xs font-medium rounded bg-blue-600 text-white hover:bg-blue-700"
                  >
                    Create
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Left Rail Mode Tabs */}
          <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 text-xs font-medium">
            {([
              { id: 'files', label: 'Files' },
              { id: 'index', label: 'Index' },
              { id: 'semantic', label: 'Match' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLeftTab(tab.id)}
                className={`py-2.5 transition-colors border-b-2 whitespace-nowrap ${
                  leftTab === tab.id
                    ? 'border-blue-600 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Left Rail Content */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {leftTab === 'files' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {effectiveFiles.length} files · {codebaseIndex.totalLines} lines
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNewFile((v) => !v)}
                    aria-label="Add new file"
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>File</span>
                  </button>
                </div>

                {showNewFile && (
                  <form onSubmit={handleCreateFile} className="space-y-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141C2B]">
                    <input
                      type="text"
                      value={newFilePath}
                      onChange={(e) => setNewFilePath(e.target.value)}
                      placeholder="src/utils/helper.ts"
                      aria-label="New file path"
                      className="w-full px-2 py-1.5 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                    />
                    {newFileError && <p className="text-xs text-red-500">{newFileError}</p>}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowNewFile(false)}
                        className="px-2 py-1 text-xs text-slate-500"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-2.5 py-1 text-xs font-medium rounded bg-blue-600 text-white"
                      >
                        Add
                      </button>
                    </div>
                  </form>
                )}

                <ul className="space-y-0.5">
                  {effectiveFiles.map((file) => {
                    const isSelected = currentFile?.path === file.path;
                    return (
                      <li key={file.path} className="group flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => selectFile(file.path)}
                          className={`flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-md text-left text-xs font-mono transition-colors truncate ${
                            isSelected
                              ? 'bg-blue-600/10 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-medium'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                          <span className="truncate">{file.path}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (settings.requireDestructiveConfirm) {
                              setPendingDeletePath(file.path);
                            } else {
                              void confirmDeleteFile(file.path);
                            }
                          }}
                          aria-label={`Delete ${file.path}`}
                          className="p-1 rounded text-slate-400 hover:text-red-500 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {pendingDeletePath && (
                  <div
                    role="dialog"
                    aria-label="Confirm file deletion"
                    className="p-3 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 space-y-2"
                  >
                    <p className="text-xs text-slate-800 dark:text-slate-200">
                      Confirm destructive delete of <code className="font-mono">{pendingDeletePath}</code>?
                    </p>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingDeletePath(null)}
                        className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void confirmDeleteFile(pendingDeletePath)}
                        className="px-2.5 py-1 text-xs font-medium rounded bg-red-600 text-white hover:bg-red-700"
                      >
                        Confirm Delete
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {leftTab === 'index' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                    Architecture Summary
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {codebaseIndex.architectureSummary}
                  </p>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5 flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>Dependency Graph ({codebaseIndex.edges.length})</span>
                  </h3>
                  {codebaseIndex.edges.length === 0 ? (
                    <p className="text-xs text-slate-500">No cross-file imports detected.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {codebaseIndex.edges.map((edge, idx) => (
                        <li
                          key={`${edge.from}-${edge.to}-${idx}`}
                          className="text-xs font-mono text-slate-600 dark:text-slate-300 border-b border-slate-200/70 dark:border-slate-800/70 pb-1.5"
                        >
                          <div className="truncate">{edge.from}</div>
                          <div className={edge.resolved ? 'text-slate-500' : 'text-red-500'}>
                            → {edge.to} {!edge.resolved && '(unresolved)'}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                    Indexed Symbols ({codebaseIndex.symbols.length})
                  </h3>
                  <ul className="space-y-1">
                    {codebaseIndex.symbols.map((sym, idx) => (
                      <li key={`${sym.file}-${sym.name}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => selectFile(sym.file)}
                          className="w-full text-left px-2 py-1 rounded hover:bg-slate-200/60 dark:hover:bg-slate-800/60 text-xs transition-colors"
                        >
                          <div className="font-mono text-slate-900 dark:text-slate-100 truncate">
                            {sym.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {sym.kind} · {sym.file}:{sym.line}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {leftTab === 'semantic' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Rank files by cosine similarity using <code className="font-mono">gemini-embedding-2</code>. Supports text and optional image/audio queries.
                </p>
                <form onSubmit={handleSemanticSearch} className="space-y-2">
                  <input
                    type="text"
                    value={semanticQuery}
                    onChange={(e) => setSemanticQuery(e.target.value)}
                    placeholder="e.g. cycle detection or retry backoff"
                    aria-label="Semantic code search query"
                    className="w-full px-2.5 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141C2B] text-slate-900 dark:text-slate-100"
                  />
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Optional diagram/audio reference
                    <input
                      type="file"
                      accept="image/*,audio/*"
                      onChange={(e) => setSemanticMedia(e.target.files?.[0] ?? null)}
                      className="mt-1 block w-full text-[11px] text-slate-600 dark:text-slate-300 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[11px] file:bg-slate-200 dark:file:bg-slate-800"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={semanticLoading}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
                  >
                    {semanticLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>Search Codebase</span>
                  </button>
                </form>

                {semanticError && (
                  <p className="text-xs text-red-500">{semanticError}</p>
                )}

                {semanticMatches.length > 0 && (
                  <ul className="space-y-2 pt-1">
                    {semanticMatches.map((m) => (
                      <li key={m.path} className="border-b border-slate-200 dark:border-slate-800 pb-2">
                        <button
                          type="button"
                          onClick={() => selectFile(m.path)}
                          className="w-full text-left hover:text-blue-600 dark:hover:text-blue-400"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono font-medium truncate">{m.path}</span>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                              {(m.similarity * 100).toFixed(1)}%
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 line-clamp-2">
                            {m.preview}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* CENTER COLUMN: Code Editor + Bottom Execution/Test Workbench */}
        <section
          aria-label="Code Editor and Execution Workbench"
          className={`${
            mobilePane === 'editor' ? 'flex' : 'hidden'
          } lg:flex flex-1 flex-col min-w-0 min-h-0 bg-white dark:bg-[#0B0F17]`}
        >
          {/* Editor Toolbar */}
          <div className="h-11 px-3 sm:px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
            <div className="flex items-center gap-2 min-w-0 text-xs">
              <span className="font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                <span className="sm:hidden">
                  {currentFile ? currentFile.path.split('/').pop() : 'No file'}
                </span>
                <span className="hidden sm:inline">
                  {currentFile?.path ?? 'No file selected'}
                </span>
              </span>
              {currentFile && (
                <span className="hidden md:inline text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                  · {currentFile.language} · {lineCount} lines · {(byteSize / 1024).toFixed(1)} KB
                  {isDirty ? ' · Unsaved' : ''}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleSaveCurrentFile()}
                disabled={!currentFile || !isDirty}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
              <button
                type="button"
                onClick={() => void runFileInSandbox()}
                disabled={!currentFile || runningSandbox}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 whitespace-nowrap"
              >
                {runningSandbox ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                <span className="sm:hidden">Run</span>
                <span className="hidden sm:inline">Run File</span>
              </button>
              <button
                type="button"
                onClick={() => void runTestsInSandbox()}
                disabled={runningSandbox}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span className="sm:hidden">Tests</span>
                <span className="hidden sm:inline">Run Tests</span>
              </button>
            </div>
          </div>

          {/* Code Editor Surface */}
          <div className="flex-1 flex min-h-0 overflow-hidden bg-slate-50/40 dark:bg-[#0D121C]">
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-12 py-3 pr-3 text-right font-mono text-xs leading-6 text-slate-400 dark:text-slate-600 select-none overflow-hidden border-r border-slate-200/70 dark:border-slate-800/70 tabular-nums shrink-0"
            >
              {Array.from({ length: Math.max(1, lineCount) }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              aria-label={`Code editor for ${currentFile?.path ?? 'workspace file'}`}
              value={effectiveContent}
              onScroll={(e) => {
                if (gutterRef.current) {
                  gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                }
              }}
              onChange={(e) => {
                setDraftContent(e.target.value);
                setIsDirty(true);
              }}
              spellCheck={false}
              className="code-editor flex-1 w-full h-full p-3 bg-transparent text-xs leading-6 text-slate-900 dark:text-slate-100 focus:outline-none resize-none overflow-auto whitespace-pre"
            />
          </div>

          {/* Bottom Workbench: Terminal, Tests, Diagnostics, Audit */}
          <div className="h-56 xl:h-64 border-t border-slate-200 dark:border-slate-800 flex flex-col shrink-0 bg-white dark:bg-[#0E1420]">
            <div className="px-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-5 text-xs font-medium">
                {([
                  { id: 'terminal', label: 'Terminal' },
                  {
                    id: 'tests',
                    label: testReport
                      ? `Tests (${testReport.passed}/${testReport.total})`
                      : 'Tests',
                  },
                  {
                    id: 'diagnostics',
                    label: `Diagnostics (${codebaseIndex.diagnostics.length})`,
                  },
                  { id: 'audit', label: `Audit (${auditLogs.length})` },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBottomTab(t.id)}
                    className={`py-2.5 border-b-2 transition-colors whitespace-nowrap tabular-nums ${
                      bottomTab === t.id
                        ? 'border-blue-600 text-slate-900 dark:text-white'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {currentFile && (
                <div className="hidden sm:flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() =>
                      void handleSendAgentPrompt(
                        `Explain the architecture, complexity, and edge cases of ${currentFile.path}.`,
                        'chat'
                      )
                    }
                    className="hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
                  >
                    Explain file
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleSendAgentPrompt(
                        `Write comprehensive unit tests for ${currentFile.path} and verify them.`,
                        'autonomous'
                      )
                    }
                    className="hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
                  >
                    Generate tests
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {bottomTab === 'terminal' && (
                <div className="h-full flex flex-col justify-between gap-2">
                  <div className="space-y-1 font-mono text-xs overflow-y-auto">
                    {terminalLines.map((line, idx) => (
                      <div
                        key={idx}
                        className={
                          line.kind === 'cmd'
                            ? 'text-blue-600 dark:text-blue-400 font-medium'
                            : line.kind === 'err'
                              ? 'text-red-600 dark:text-red-400 whitespace-pre-wrap'
                              : 'text-slate-700 dark:text-slate-300 whitespace-pre-wrap'
                        }
                      >
                        {line.text}
                      </div>
                    ))}
                  </div>
                  <form onSubmit={handleTerminalSubmit} className="flex items-center gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <Terminal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={terminalCmd}
                      onChange={(e) => setTerminalCmd(e.target.value)}
                      placeholder='Run sandbox command: "run src/engine/runner.ts", "test", "ls", "audit"'
                      aria-label="Sandbox terminal command"
                      className="flex-1 bg-transparent font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </form>
                </div>
              )}

              {bottomTab === 'tests' && (
                <div className="space-y-3">
                  {!testReport ? (
                    <div className="flex items-center justify-between gap-4 py-4">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        No verified test run yet. Run the isolated test runner to execute workspace test suites.
                      </p>
                      <button
                        type="button"
                        onClick={() => void runTestsInSandbox()}
                        className="px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap"
                      >
                        Execute Tests
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-4 text-xs">
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {testReport.verified ? 'Verified Execution' : 'No Suites Found'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {testReport.passed} passed
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={testReport.failed > 0 ? 'text-red-500' : 'text-slate-500'}>
                            {testReport.failed} failed
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-500">{testReport.durationMs}ms</span>
                        </div>

                        {testReport.failed > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleSendAgentPrompt(
                                `Debug and fix the failing tests:\n${testReport.cases
                                  .filter((c) => c.status === 'failed')
                                  .map((c) => `- ${c.file} :: ${c.name} => ${c.error}`)
                                  .join('\n')}`,
                                'autonomous'
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-red-600 text-white hover:bg-red-700"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            <span>Auto-Debug Failures</span>
                          </button>
                        )}
                      </div>

                      <div className="divide-y divide-slate-200 dark:divide-slate-800">
                        {testReport.cases.map((tc, idx) => (
                          <div key={idx} className="py-2 flex items-start justify-between gap-3 text-xs">
                            <div className="flex items-start gap-2 min-w-0">
                              {tc.status === 'passed' ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                              ) : (
                                <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {tc.name}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500">
                                  {tc.file} · {tc.status.toUpperCase()}
                                </div>
                                {tc.error && (
                                  <pre className="mt-1 text-[11px] font-mono text-red-500 whitespace-pre-wrap">
                                    {tc.error}
                                  </pre>
                                )}
                              </div>
                            </div>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                              {tc.durationMs}ms
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {bottomTab === 'diagnostics' && (
                <div className="space-y-2">
                  {codebaseIndex.diagnostics.length === 0 ? (
                    <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 py-3">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>No broken imports, syntax errors, or static security issues detected across {effectiveFiles.length} files.</span>
                    </div>
                  ) : (
                    codebaseIndex.diagnostics.map((d, idx) => (
                      <div
                        key={idx}
                        className="flex items-start justify-between gap-3 py-2 border-b border-slate-200 dark:border-slate-800 text-xs"
                      >
                        <div className="flex items-start gap-2">
                          {d.severity === 'security' ? (
                            <ShieldAlert className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {d.message}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {d.severity.toUpperCase()} · {d.code} · {d.file}:{d.line}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {d.suggestion}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => selectFile(d.file)}
                          className="text-xs text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                        >
                          Open
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {bottomTab === 'audit' && (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {auditLogs.length === 0 ? (
                    <p className="py-3 text-slate-500">
                      Execution, file patch, and security policy events will be logged here.
                    </p>
                  ) : (
                    auditLogs.map((entry) => (
                      <div key={entry.id} className="py-1.5 flex items-center justify-between gap-4">
                        <div className="min-w-0 truncate">
                          <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                            {entry.action}
                          </span>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span className="font-mono text-slate-600 dark:text-slate-300">{entry.target}</span>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span className="text-slate-500">{entry.details}</span>
                        </div>
                        <span
                          className={`font-mono text-[11px] shrink-0 ${
                            entry.status === 'blocked' || entry.status === 'error'
                              ? 'text-red-500'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {entry.status.toUpperCase()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* RIGHT RAIL: Autonomous Coding Engine & Multi-Turn Gemini Chatbot */}
        <aside
          aria-label="AI Coding Agent"
          className={`${
            mobilePane === 'agent' ? 'flex w-full' : 'hidden'
          } lg:flex lg:w-[390px] xl:w-[430px] shrink-0 flex-col border-l border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0E1420] min-h-0`}
        >
          {/* Agent Controls Header */}
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-800/80">
                <button
                  type="button"
                  onClick={() => setAgentMode('chat')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    agentMode === 'chat'
                      ? 'bg-white dark:bg-[#161F31] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Chat
                </button>
                <button
                  type="button"
                  onClick={() => setAgentMode('autonomous')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    agentMode === 'autonomous'
                      ? 'bg-white dark:bg-[#161F31] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Autonomous Engine
                </button>
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={highThinking}
                  onChange={(e) => setHighThinking(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 accent-blue-600"
                />
                <span>High Thinking</span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value as GeminiCodingModel)}
                aria-label="Select Gemini model"
                className="px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141C2B] text-slate-900 dark:text-slate-100"
              >
                <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
                <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite</option>
                <option value="gemini-4-neon">Gemini 4 Neon</option>
                <option value="gemini-4-carbon">Gemini 4 Carbon</option>
              </select>

              <select
                value={persona}
                onChange={(e) => setPersona(e.target.value as AgentPersona)}
                aria-label="Select engineering role"
                className="px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141C2B] text-slate-900 dark:text-slate-100"
              >
                <option value="principal-architect">Principal Architect</option>
                <option value="debugger">Root-Cause Debugger</option>
                <option value="code-reviewer">Code Reviewer</option>
                <option value="security-auditor">Security Auditor</option>
                <option value="test-engineer">Test Engineer</option>
              </select>
            </div>

            {agentMode === 'chat' && (
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-500 dark:text-slate-400 mr-1">Grounding:</span>
                {([
                  { id: 'none', label: 'Codebase' },
                  { id: 'search', label: 'Google Search' },
                  { id: 'maps', label: 'Google Maps' },
                ] as const).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGrounding(g.id)}
                    className={`px-2 py-1 rounded text-xs transition-colors whitespace-nowrap ${
                      grounding === g.id
                        ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300 font-medium'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Scrollable Message Thread */}
          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {messages.length === 0 ? (
              <div className="space-y-4 py-4">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Autonomous Coding & Architecture Assistant
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Full repository context ({effectiveFiles.length} files), {memories.length} persistent memories, and {lessons.length} feedback lesson(s) are loaded automatically.
                </p>
                <div className="space-y-1.5">
                  {[
                    'Add a critical-path duration analyzer to scheduler.ts with unit tests',
                    'Review this repository for edge cases, security risks, and algorithmic bottlenecks',
                    'Search latest Node.js 22 native test runner best practices',
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => setPromptInput(sample)}
                      className="w-full text-left px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141C2B] text-slate-700 dark:text-slate-300 hover:border-blue-500/50 transition-colors"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <article
                  key={msg.id}
                  className={`space-y-2 ${
                    msg.role === 'user'
                      ? 'pl-6'
                      : 'border-t border-slate-200/80 dark:border-slate-800/80 pt-4 first:border-t-0 first:pt-0'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      {msg.role === 'user' ? 'You' : 'ForgeCode'} · {msg.model}
                      {msg.thinkingUsed ? ' · High Thinking' : ''}
                    </span>
                    {msg.role === 'assistant' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void speakMessage(msg)}
                          aria-label="Read response aloud"
                          className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-400"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>{speakingMessageId === msg.id ? 'Stop' : 'Speak'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onLogFeedbackLesson({
                              taskSummary: msg.content.slice(0, 90),
                              outcome: 'passed',
                              whatWorked: 'Verified assistant output accepted into workspace workflow.',
                              whatFailed: '',
                              lesson: msg.content.slice(0, 220),
                            })
                          }
                          className="hover:text-emerald-600 dark:hover:text-emerald-400"
                        >
                          Save lesson
                        </button>
                      </div>
                    )}
                  </div>

                  {msg.role === 'user' ? (
                    <div className="p-3 rounded-lg bg-blue-600 text-white text-xs leading-relaxed whitespace-pre-wrap">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* Multi-Stage Autonomous Reasoning Timeline */}
                      {msg.stages && msg.stages.length > 0 && (
                        <div className="space-y-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Reasoning Stages & Trade-Offs
                          </div>
                          {msg.stages.map((st, idx) => (
                            <div key={idx} className="text-xs space-y-0.5">
                              <div className="font-medium text-slate-800 dark:text-slate-200">
                                {idx + 1}. {st.stage}
                              </div>
                              <p className="text-slate-600 dark:text-slate-400">{st.summary}</p>
                              {st.tradeoffs && st.tradeoffs.length > 0 && (
                                <p className="text-[11px] text-slate-500">
                                  Trade-offs: {st.tradeoffs.join(' · ')}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      <SafeMarkdown content={msg.content} />

                      {/* Proposed Multi-File Patches */}
                      {msg.patches && msg.patches.length > 0 && (
                        <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Proposed Patches ({msg.patches.length})
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                for (const p of msg.patches ?? []) {
                                  await applyPatch(p);
                                }
                              }}
                              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              Apply All
                            </button>
                          </div>
                          {msg.patches.map((patch, idx) => (
                            <div
                              key={`${patch.path}-${idx}`}
                              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141C2B] flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-mono text-xs text-slate-900 dark:text-slate-100 truncate">
                                  {patch.path}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {patch.action} · {patch.rationale}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void applyPatch(patch)}
                                className="px-2.5 py-1 text-xs font-medium rounded bg-blue-600 hover:bg-blue-700 text-white shrink-0"
                              >
                                Apply
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Grounding Citations (Google Search & Google Maps) */}
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Verified Sources
                          </div>
                          <ul className="space-y-1">
                            {msg.sources
                              .filter((s) => isSafeHttpUrl(s.uri))
                              .map((src, idx) => (
                                <li key={`${src.uri}-${idx}`} className="text-xs">
                                  <a
                                    href={src.uri}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 hover:underline"
                                  >
                                    {src.type === 'maps' ? (
                                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                                    ) : (
                                      <Globe className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                    <span className="truncate">{src.title}</span>
                                  </a>
                                  {src.snippets && src.snippets.length > 0 && (
                                    <p className="text-[11px] text-slate-500 pl-5 mt-0.5">
                                      {src.snippets[0]}
                                    </p>
                                  )}
                                </li>
                              ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              ))
            )}

            {aiBusy && (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                <span>
                  {agentMode === 'autonomous'
                    ? 'Analyzing codebase, designing patches, and verifying tests...'
                    : 'Generating response...'}
                </span>
              </div>
            )}

            {aiError && (
              <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                {aiError}
              </div>
            )}
          </div>

          {/* Prompt Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendAgentPrompt();
            }}
            className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F17] space-y-2"
          >
            <textarea
              rows={3}
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void handleSendAgentPrompt();
                }
              }}
              placeholder={
                agentMode === 'autonomous'
                  ? 'Describe an engineering feature, bug fix, or refactor to plan, patch, and test...'
                  : 'Ask about this codebase, architecture, or web/location data...'
              }
              aria-label="Engineering prompt"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#121927] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">Ctrl/Cmd + Enter to send</span>
              <button
                type="submit"
                disabled={aiBusy || !promptInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-40 whitespace-nowrap"
              >
                {agentMode === 'autonomous' ? (
                  <Sparkles className="w-3.5 h-3.5" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{agentMode === 'autonomous' ? 'Run Autonomous Plan' : 'Send'}</span>
              </button>
            </div>
          </form>
        </aside>
      </div>
    </div>
  );
}
