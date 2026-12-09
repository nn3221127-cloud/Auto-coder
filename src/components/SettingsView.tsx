import React from 'react';
import { Moon, ShieldCheck, Sun } from 'lucide-react';
import type { GeminiCodingModel, WorkspaceSettings } from '../utils/types';
import { useAuth } from '../contexts/AuthContext';

interface SettingsViewProps {
  settings: WorkspaceSettings;
  onUpdateSettings: (next: Partial<WorkspaceSettings>) => void;
}

export function SettingsView({ settings, onUpdateSettings }: SettingsViewProps) {
  const { user, signInWithGoogle, logout } = useAuth();

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
          Workspace Settings & Security Controls
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Configure model defaults, sandbox execution limits, appearance, and account synchronization.
        </p>
      </div>

      {/* Appearance */}
      <section className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-6">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Appearance
        </h2>
        <div className="flex items-center justify-between gap-4">
          <div className="text-sm text-slate-600 dark:text-slate-400">
            Switch between dark IDE contrast and crisp light mode.
          </div>
          <div className="inline-flex p-1 rounded-lg bg-slate-200/80 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'light' })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                settings.theme === 'light'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Light</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'dark' })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                settings.theme === 'dark'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>Dark</span>
            </button>
          </div>
        </div>
      </section>

      {/* Model Configuration */}
      <section className="space-y-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Model & Reasoning Defaults
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="default-model" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Default Coding Model
            </label>
            <select
              id="default-model"
              value={settings.defaultModel}
              onChange={(e) => onUpdateSettings({ defaultModel: e.target.value as GeminiCodingModel })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
            >
              <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (General)</option>
              <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (Fast)</option>
              <option value="gemini-4-neon">Gemini 4 Neon (Complex Interactive)</option>
              <option value="gemini-4-carbon">Gemini 4 Carbon (Deep Reasoning)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="sandbox-timeout" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Sandbox Execution Timeout ({settings.sandboxTimeoutMs} ms)
            </label>
            <input
              id="sandbox-timeout"
              type="range"
              min={500}
              max={5000}
              step={250}
              value={settings.sandboxTimeoutMs}
              onChange={(e) => onUpdateSettings({ sandboxTimeoutMs: Number(e.target.value) })}
              className="w-full accent-blue-600 mt-2"
            />
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.highThinkingDefault}
            onChange={(e) => onUpdateSettings({ highThinkingDefault: e.target.checked })}
            className="rounded accent-blue-600"
          />
          <span>Enable High Thinking depth by default for complex queries</span>
        </label>
      </section>

      {/* Security & Permissions */}
      <section className="space-y-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-500" />
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Sandbox & Permission Policy
          </h2>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.requireDestructiveConfirm}
            onChange={(e) => onUpdateSettings({ requireDestructiveConfirm: e.target.checked })}
            className="rounded accent-blue-600"
          />
          <span>Require explicit confirmation before destructive file deletions</span>
        </label>

        <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.fineTuningConsent}
            onChange={(e) => onUpdateSettings({ fineTuningConsent: e.target.checked })}
            className="rounded accent-blue-600"
          />
          <span>Allow curated, validated solutions to be added to my fine-tuning dataset</span>
        </label>
      </section>

      {/* Account Persistence */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Account & Cloud Workspace Sync
        </h2>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <div className="text-sm">
            {user ? (
              <>
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  Signed in as {user.displayName || user.email}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Your repositories, conversation history, memories, and feedback lessons are automatically synced to your account.
                </p>
              </>
            ) : (
              <>
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  Guest Preview Session
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sign in with Google to save projects, memories, and audit history across sessions.
                </p>
              </>
            )}
          </div>
          {user ? (
            <button
              type="button"
              onClick={() => void logout()}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Sign out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
            >
              Sign in with Google
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
