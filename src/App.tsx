import React, { useEffect, useMemo, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { TopNav, type MainTab } from './components/TopNav';
import { WorkspaceView } from './components/WorkspaceView';
import { ResearchDocsView } from './components/ResearchDocsView';
import { VoiceTranslateView } from './components/VoiceTranslateView';
import { MemoryEvalView } from './components/MemoryEvalView';
import { SettingsView } from './components/SettingsView';
import {
  SEEDED_FEEDBACK,
  SEEDED_MEMORIES,
  SEEDED_PROJECTS,
  SEEDED_TRAINING_EXAMPLES,
} from './utils/starterProjects';
import { indexCodebase } from './utils/codebaseIntel';
import type {
  AuditEntry,
  ChatMessage,
  FeedbackLesson,
  MemoryItem,
  TrainingExample,
  WorkspaceFile,
  WorkspaceProject,
  WorkspaceSettings,
} from './utils/types';

const DEFAULT_SETTINGS: WorkspaceSettings = {
  theme: 'dark',
  defaultModel: 'gemini-4-hydrogen',
  highThinkingDefault: false,
  sandboxTimeoutMs: 2000,
  requireDestructiveConfirm: true,
  fineTuningConsent: false,
};

function ForgeCodeApp() {
  const { user, getIdToken } = useAuth();
  const [activeTab, setActiveTab] = useState<MainTab>('workspace');
  const [settings, setSettings] = useState<WorkspaceSettings>(DEFAULT_SETTINGS);

  const [projects, setProjects] = useState<WorkspaceProject[]>(SEEDED_PROJECTS);
  const [activeProjectId, setActiveProjectId] = useState<number>(SEEDED_PROJECTS[0].id);
  const [messagesByProject, setMessagesByProject] = useState<Record<number, ChatMessage[]>>({});
  const [memories, setMemories] = useState<MemoryItem[]>(SEEDED_MEMORIES);
  const [lessons, setLessons] = useState<FeedbackLesson[]>(SEEDED_FEEDBACK);
  const [trainingExamples, setTrainingExamples] = useState<TrainingExample[]>(SEEDED_TRAINING_EXAMPLES);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([
    {
      id: 1,
      action: 'workspace.init',
      target: 'task-scheduler-core',
      status: 'verified',
      details: 'Isolated sandbox and static analyzer initialized',
      createdAt: new Date().toISOString(),
    },
  ]);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Sync HTML .dark class with settings.theme
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  const authFetch = async (url: string, init: RequestInit = {}) => {
    const token = await getIdToken();
    if (!token) return null;
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, { ...init, headers });
  };

  // Load authenticated user's persisted data from Cloud SQL PostgreSQL
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const loadUserWorkspace = async () => {
      setSyncError(null);
      try {
        const res = await authFetch('/api/workspace/bootstrap');
        if (!res || !res.ok) {
          throw new Error('Could not load saved workspace data.');
        }
        const data = await res.json();
        if (cancelled) return;

        if (Array.isArray(data.projects) && data.projects.length > 0) {
          setProjects(data.projects);
          setActiveProjectId(data.projects[0].id);
        }
        if (Array.isArray(data.memories)) setMemories(data.memories);
        if (Array.isArray(data.feedbackLessons)) setLessons(data.feedbackLessons);
        if (Array.isArray(data.trainingExamples)) setTrainingExamples(data.trainingExamples);
        if (Array.isArray(data.auditLogs)) setAuditLogs(data.auditLogs);
      } catch (err) {
        if (!cancelled) {
          setSyncError(err instanceof Error ? err.message : 'Workspace sync unavailable.');
        }
      }
    };

    void loadUserWorkspace();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Load chat history for active project when signed in
  useEffect(() => {
    if (!user || !activeProjectId) return;
    let cancelled = false;

    const loadMessages = async () => {
      try {
        const res = await authFetch(`/api/projects/${activeProjectId}/messages`);
        if (!res || !res.ok) return;
        const rows = await res.json();
        if (cancelled || !Array.isArray(rows)) return;
        const mapped: ChatMessage[] = rows.map((r: Record<string, unknown>) => {
          let meta: Record<string, unknown> = {};
          if (typeof r.metadataJson === 'string') {
            try {
              meta = JSON.parse(r.metadataJson);
            } catch {
              // ignore
            }
          }
          return {
            id: String(r.id),
            role: r.role === 'user' ? 'user' : 'assistant',
            content: String(r.content ?? ''),
            model: String(r.model ?? 'gemini-4-hydrogen'),
            mode: (r.mode as ChatMessage['mode']) || 'chat',
            createdAt: String(r.createdAt ?? new Date().toISOString()),
            sources: Array.isArray(meta.sources) ? (meta.sources as ChatMessage['sources']) : undefined,
            patches: Array.isArray(meta.patches) ? (meta.patches as ChatMessage['patches']) : undefined,
            stages: Array.isArray(meta.stages) ? (meta.stages as ChatMessage['stages']) : undefined,
            thinkingUsed: Boolean(meta.thinkingUsed),
          };
        });
        setMessagesByProject((prev) => ({ ...prev, [activeProjectId]: mapped }));
      } catch {
        // Keep current messages
      }
    };

    void loadMessages();
    return () => {
      cancelled = true;
    };
  }, [user, activeProjectId]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  const activeMessages = messagesByProject[activeProject.id] ?? [];

  const workspaceSummary = useMemo(() => {
    const idx = indexCodebase(activeProject.files);
    return `Project: ${activeProject.name} (${activeProject.description}). ${idx.architectureSummary}. Files: ${activeProject.files.map((f) => f.path).join(', ')}.`;
  }, [activeProject]);

  const handleCreateProject = async (input: {
    name: string;
    description: string;
    primaryLanguage: string;
  }) => {
    const starterFile: WorkspaceFile = {
      path:
        input.primaryLanguage === 'python'
          ? 'main.py'
          : input.primaryLanguage === 'rust'
            ? 'src/main.rs'
            : input.primaryLanguage === 'go'
              ? 'main.go'
              : 'src/index.ts',
      language: input.primaryLanguage as WorkspaceFile['language'],
      content:
        input.primaryLanguage === 'python'
          ? 'def main():\n    print("Project initialized")\n\nif __name__ == "__main__":\n    main()\n'
          : 'export function main(): string {\n  return "Project initialized";\n}\n\nconsole.log(main());\n',
    };

    if (user) {
      const res = await authFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ ...input, files: [starterFile] }),
      });
      if (res && res.ok) {
        const created = (await res.json()) as WorkspaceProject;
        setProjects((prev) => [created, ...prev]);
        setActiveProjectId(created.id);
        return;
      }
    }

    const localProject: WorkspaceProject = {
      id: Date.now(),
      name: input.name,
      description: input.description,
      primaryLanguage: input.primaryLanguage,
      architectureNotes: '',
      files: [starterFile],
    };
    setProjects((prev) => [localProject, ...prev]);
    setActiveProjectId(localProject.id);
  };

  const handleSaveFile = async (file: WorkspaceFile) => {
    setProjects((prev) =>
      prev.map((proj) => {
        if (proj.id !== activeProject.id) return proj;
        const exists = proj.files.some((f) => f.path === file.path);
        const nextFiles = exists
          ? proj.files.map((f) => (f.path === file.path ? { ...f, ...file } : f))
          : [...proj.files, file];
        return { ...proj, files: nextFiles };
      })
    );

    if (user) {
      await authFetch(`/api/projects/${activeProject.id}/files`, {
        method: 'PUT',
        body: JSON.stringify({
          path: file.path,
          language: file.language,
          content: file.content,
        }),
      });
    }
  };

  const handleDeleteFile = async (filePath: string) => {
    setProjects((prev) =>
      prev.map((proj) => {
        if (proj.id !== activeProject.id) return proj;
        return { ...proj, files: proj.files.filter((f) => f.path !== filePath) };
      })
    );

    if (user) {
      await authFetch(`/api/projects/${activeProject.id}/files`, {
        method: 'DELETE',
        body: JSON.stringify({ path: filePath }),
      });
    }
  };

  const handleAppendMessages = async (newMessages: ChatMessage[]) => {
    setMessagesByProject((prev) => ({
      ...prev,
      [activeProject.id]: [...(prev[activeProject.id] ?? []), ...newMessages],
    }));

    if (user) {
      for (const msg of newMessages) {
        await authFetch(`/api/projects/${activeProject.id}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            role: msg.role,
            content: msg.content,
            model: msg.model,
            mode: msg.mode,
            metadataJson: JSON.stringify({
              sources: msg.sources,
              patches: msg.patches,
              stages: msg.stages,
              thinkingUsed: msg.thinkingUsed,
            }),
          }),
        });
      }
    }
  };

  const handleAddMemory = async (input: {
    category: MemoryItem['category'];
    title: string;
    content: string;
    language: string;
  }) => {
    if (user) {
      const res = await authFetch('/api/memories', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      if (res && res.ok) {
        const created = (await res.json()) as MemoryItem;
        setMemories((prev) => [created, ...prev]);
        return;
      }
    }

    setMemories((prev) => [
      {
        id: Date.now(),
        ...input,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const handleDeleteMemory = async (id: number) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
    if (user) {
      await authFetch(`/api/memories/${id}`, { method: 'DELETE' });
    }
  };

  const handleAddLesson = async (input: {
    taskSummary: string;
    outcome: FeedbackLesson['outcome'];
    whatWorked: string;
    whatFailed: string;
    lesson: string;
  }) => {
    if (user) {
      const res = await authFetch('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({ ...input, projectId: activeProject.id }),
      });
      if (res && res.ok) {
        const created = (await res.json()) as FeedbackLesson;
        setLessons((prev) => [created, ...prev]);
        return;
      }
    }

    setLessons((prev) => [
      {
        id: Date.now(),
        projectId: activeProject.id,
        ...input,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const handleAddTrainingExample = async (input: {
    datasetVersion: string;
    prompt: string;
    completion: string;
    language: string;
    evalScore: number;
    approved: boolean;
    consentGranted: boolean;
  }) => {
    if (user) {
      const res = await authFetch('/api/training', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      if (res && res.ok) {
        const created = (await res.json()) as TrainingExample;
        setTrainingExamples((prev) => [created, ...prev]);
        return;
      }
    }

    setTrainingExamples((prev) => [
      {
        id: Date.now(),
        ...input,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const handleToggleExampleApproval = async (id: number, approved: boolean) => {
    setTrainingExamples((prev) =>
      prev.map((ex) => (ex.id === id ? { ...ex, approved } : ex))
    );
    if (user) {
      await authFetch(`/api/training/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ approved }),
      });
    }
  };

  const handleRecordAudit = async (entry: {
    action: string;
    target: string;
    status: AuditEntry['status'];
    details: string;
  }) => {
    const localEntry: AuditEntry = {
      id: Date.now(),
      ...entry,
      createdAt: new Date().toISOString(),
    };
    setAuditLogs((prev) => [localEntry, ...prev].slice(0, 100));

    if (user) {
      await authFetch('/api/audit', {
        method: 'POST',
        body: JSON.stringify(entry),
      });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      <TopNav activeTab={activeTab} onSelectTab={setActiveTab} />

      {syncError && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900/60 px-6 py-2 text-xs text-amber-800 dark:text-amber-200">
          {syncError}
        </div>
      )}

      {activeTab === 'workspace' && (
        <WorkspaceView
          projects={projects}
          activeProject={activeProject}
          onSelectProject={setActiveProjectId}
          onCreateProject={handleCreateProject}
          onSaveFile={handleSaveFile}
          onDeleteFile={handleDeleteFile}
          messages={activeMessages}
          onAppendMessages={handleAppendMessages}
          memories={memories}
          lessons={lessons}
          onLogFeedbackLesson={handleAddLesson}
          auditLogs={auditLogs}
          onRecordAudit={handleRecordAudit}
          settings={settings}
        />
      )}

      {activeTab === 'research' && <ResearchDocsView />}

      {activeTab === 'voice' && <VoiceTranslateView workspaceSummary={workspaceSummary} />}

      {activeTab === 'memory' && (
        <MemoryEvalView
          memories={memories}
          onAddMemory={handleAddMemory}
          onDeleteMemory={handleDeleteMemory}
          lessons={lessons}
          onAddLesson={handleAddLesson}
          trainingExamples={trainingExamples}
          fineTuningConsent={settings.fineTuningConsent}
          onToggleConsent={(fineTuningConsent) =>
            setSettings((prev) => ({ ...prev, fineTuningConsent }))
          }
          onAddTrainingExample={handleAddTrainingExample}
          onToggleExampleApproval={handleToggleExampleApproval}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsView
          settings={settings}
          onUpdateSettings={(next) => setSettings((prev) => ({ ...prev, ...next }))}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ForgeCodeApp />
    </AuthProvider>
  );
}
