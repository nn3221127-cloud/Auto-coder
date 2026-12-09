import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Languages,
  Loader2,
  Mic,
  MicOff,
  Play,
  Square,
  Volume2,
} from 'lucide-react';
import { float32ToPcm16Base64, Pcm24kPlaybackQueue } from '../utils/audioPcm';

interface VoiceTranslateViewProps {
  workspaceSummary: string;
}

type StudioTab = 'live-voice' | 'live-translate' | 'tts';

const PRESET_VOICES = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'];

const TARGET_LANGUAGES = [
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'zh', label: 'Mandarin Chinese' },
  { code: 'hi', label: 'Hindi' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'it', label: 'Italian' },
  { code: 'ar', label: 'Arabic' },
  { code: 'en', label: 'English' },
];

export function VoiceTranslateView({ workspaceSummary }: VoiceTranslateViewProps) {
  const [studioTab, setStudioTab] = useState<StudioTab>('live-voice');

  // Shared Live WebSocket + Audio refs
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playbackRef = useRef<Pcm24kPlaybackQueue | null>(null);

  // Live Voice Conversation state (gemini-4-live)
  const [liveVoiceName, setLiveVoiceName] = useState('Zephyr');
  const [liveThinking, setLiveThinking] = useState<'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH'>('MINIMAL');
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveInteractionStatus, setLiveInteractionStatus] = useState<string>('IDLE');
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveTranscripts, setLiveTranscripts] = useState<Array<{ speaker: 'You' | 'ForgeCode'; text: string }>>([]);

  // Live Speech-to-Speech Translation state (gemini-4-live-translate)
  const [targetLang, setTargetLang] = useState('es');
  const [translateVoice, setTranslateVoice] = useState('mirror');
  const [translateConnected, setTranslateConnected] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [sourceLines, setSourceLines] = useState<string[]>([]);
  const [translatedLines, setTranslatedLines] = useState<string[]>([]);

  // Text-to-Speech Studio state (gemini-3.8-flash-lite-tts / gemini-3.8-flash-tts)
  const [ttsMode, setTtsMode] = useState<'single' | 'dialogue'>('single');
  const [ttsVoice, setTtsVoice] = useState('Kore');
  const [ttsStyle, setTtsStyle] = useState('Clear, calm senior software architect explaining a design review');
  const [ttsText, setTtsText] = useState(
    'The DAG task scheduler detects cycles in linear time using Kahn topological sorting, grouping independent jobs into deterministic parallel execution waves.'
  );
  const [ttsLoading, setTtsLoading] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const [ttsModelUsed, setTtsModelUsed] = useState<string | null>(null);

  const stopRealtimeSession = () => {
    try {
      processorRef.current?.disconnect();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (inputCtxRef.current && inputCtxRef.current.state !== 'closed') {
        void inputCtxRef.current.close();
      }
      wsRef.current?.close();
      playbackRef.current?.close();
    } catch {
      // Ignore cleanup errors
    }
    processorRef.current = null;
    streamRef.current = null;
    inputCtxRef.current = null;
    wsRef.current = null;
    playbackRef.current = null;
    setLiveConnected(false);
    setTranslateConnected(false);
    setLiveInteractionStatus('IDLE');
  };

  useEffect(() => {
    return () => {
      stopRealtimeSession();
    };
  }, []);

  const startLiveVoice = async () => {
    stopRealtimeSession();
    setLiveError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(
        `${proto}//${window.location.host}/ws/live?voice=${encodeURIComponent(liveVoiceName)}&thinking=${encodeURIComponent(liveThinking)}`
      );
      wsRef.current = ws;
      playbackRef.current = new Pcm24kPlaybackQueue();

      ws.onopen = () => {
        setLiveConnected(true);
        ws.send(JSON.stringify({ workspaceSummary }));

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        inputCtxRef.current = inputCtx;
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (event) => {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            const base64 = float32ToPcm16Base64(event.inputBuffer.getChannelData(0));
            wsRef.current.send(JSON.stringify({ audio: base64 }));
          }
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.error) {
          setLiveError(msg.error);
          stopRealtimeSession();
          return;
        }
        if (msg.audio) {
          playbackRef.current?.enqueueBase64Pcm(msg.audio);
        }
        if (msg.interrupted) {
          playbackRef.current?.clear();
        }
        if (msg.interactionStatus) {
          setLiveInteractionStatus(msg.interactionStatus);
        }
        if (msg.inputTranscript) {
          setLiveTranscripts((prev) => [...prev.slice(-40), { speaker: 'You', text: msg.inputTranscript }]);
        }
        if (msg.outputTranscript) {
          setLiveTranscripts((prev) => [...prev.slice(-40), { speaker: 'ForgeCode', text: msg.outputTranscript }]);
        }
      };

      ws.onerror = () => {
        setLiveError('Live WebSocket connection error.');
        stopRealtimeSession();
      };

      ws.onclose = () => {
        setLiveConnected(false);
      };
    } catch (err) {
      setLiveError(
        err instanceof Error
          ? err.message
          : 'Microphone access is required for real-time voice sessions.'
      );
      stopRealtimeSession();
    }
  };

  const startLiveTranslation = async () => {
    stopRealtimeSession();
    setTranslateError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(
        `${proto}//${window.location.host}/ws/translate?targetLang=${encodeURIComponent(targetLang)}&voice=${encodeURIComponent(translateVoice)}`
      );
      wsRef.current = ws;
      playbackRef.current = new Pcm24kPlaybackQueue();

      ws.onopen = () => {
        setTranslateConnected(true);
        const inputCtx = new AudioContext({ sampleRate: 16000 });
        inputCtxRef.current = inputCtx;
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (event) => {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            const base64 = float32ToPcm16Base64(event.inputBuffer.getChannelData(0));
            wsRef.current.send(JSON.stringify({ audio: base64 }));
          }
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.error) {
          setTranslateError(msg.error);
          stopRealtimeSession();
          return;
        }
        if (msg.audio) {
          playbackRef.current?.enqueueBase64Pcm(msg.audio);
        }
        if (msg.interrupted) {
          playbackRef.current?.clear();
        }
        if (msg.inputTranscript) {
          setSourceLines((prev) => [...prev.slice(-30), msg.inputTranscript]);
        }
        if (msg.outputTranscript) {
          setTranslatedLines((prev) => [...prev.slice(-30), msg.outputTranscript]);
        }
      };

      ws.onerror = () => {
        setTranslateError('Live translation WebSocket connection error.');
        stopRealtimeSession();
      };

      ws.onclose = () => {
        setTranslateConnected(false);
      };
    } catch (err) {
      setTranslateError(
        err instanceof Error
          ? err.message
          : 'Microphone access is required for real-time speech translation.'
      );
      stopRealtimeSession();
    }
  };

  const handleSynthesizeSpeech = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ttsText.trim()) return;
    setTtsLoading(true);
    setTtsError(null);

    try {
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: ttsMode,
          text: ttsText.trim(),
          voiceName: ttsVoice,
          style: ttsStyle.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Speech synthesis failed');

      setTtsAudioUrl(`data:audio/wav;base64,${data.audioBase64}`);
      setTtsModelUsed(data.model);
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : 'TTS request failed');
    } finally {
      setTtsLoading(false);
    }
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
            Voice, Live Translation & Speech Studio
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Talk hands-free with your engineering partner, translate spoken meetings in real time, and narrate design reviews.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 shrink-0 self-start sm:self-auto">
          {([
            { id: 'live-voice', label: 'Live Voice' },
            { id: 'live-translate', label: 'Live Translation' },
            { id: 'tts', label: 'Text to Speech' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                stopRealtimeSession();
                setStudioTab(tab.id);
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                studioTab === tab.id
                  ? 'bg-white dark:bg-[#141C2B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {studioTab === 'live-voice' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 space-y-5">
            <div className="space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Real-Time Voice Coding Session
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Streams 16kHz PCM microphone input to <code className="font-mono">gemini-4-live</code> via the server WebSocket bridge and plays gapless 24kHz PCM responses.
              </p>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="space-y-1">
                  <label htmlFor="live-voice-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Voice
                  </label>
                  <select
                    id="live-voice-select"
                    value={liveVoiceName}
                    onChange={(e) => setLiveVoiceName(e.target.value)}
                    disabled={liveConnected}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                  >
                    {PRESET_VOICES.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="live-thinking-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Reasoning Depth
                  </label>
                  <select
                    id="live-thinking-select"
                    value={liveThinking}
                    onChange={(e) => setLiveThinking(e.target.value as typeof liveThinking)}
                    disabled={liveConnected}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                  >
                    <option value="MINIMAL">Fast Dialogue (Default)</option>
                    <option value="LOW">Low Thinking</option>
                    <option value="MEDIUM">Medium Thinking</option>
                    <option value="HIGH">High Thinking</option>
                  </select>
                </div>
              </div>
            </div>

            {liveError && (
              <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                {liveError}
              </div>
            )}

            <div className="flex items-center gap-3">
              {!liveConnected ? (
                <button
                  type="button"
                  onClick={() => void startLiveVoice()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Mic className="w-4 h-4" />
                  <span>Start Voice Conversation</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRealtimeSession}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white"
                >
                  <MicOff className="w-4 h-4" />
                  <span>End Session</span>
                </button>
              )}
            </div>

            <div className="text-xs text-slate-500 dark:text-slate-400">
              Connection: {liveConnected ? 'Streaming live audio' : 'Disconnected'} · Turn state: {liveInteractionStatus}
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 min-h-[340px] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 mb-4">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live Conversation Transcript
              </h3>
              {liveTranscripts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLiveTranscripts([])}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Clear
                </button>
              )}
            </div>

            {liveTranscripts.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center space-y-2 py-8">
                <AudioLines className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                <p className="text-xs text-slate-500 max-w-sm">
                  Start a live voice session to discuss architecture, trace bugs, or walk through files hands-free.
                </p>
              </div>
            ) : (
              <div className="space-y-3 overflow-y-auto max-h-[340px]">
                {liveTranscripts.map((item, idx) => (
                  <div key={idx} className="text-xs space-y-0.5">
                    <div className="font-medium text-slate-500">{item.speaker}</div>
                    <p className="text-slate-800 dark:text-slate-200">{item.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {studioTab === 'live-translate' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 space-y-5">
            <div className="space-y-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Real-Time Speech-to-Speech Interpreter
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Uses <code className="font-mono">gemini-4-live-translate</code> on the dedicated <code className="font-mono">v1beta</code> Live API to translate spoken audio into the selected target language with optional speaker voice mirroring.
              </p>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="space-y-1">
                  <label htmlFor="translate-target-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Target Language
                  </label>
                  <select
                    id="translate-target-lang"
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    disabled={translateConnected}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                  >
                    {TARGET_LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.label} ({lang.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="translate-voice-mode" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Output Voice
                  </label>
                  <select
                    id="translate-voice-mode"
                    value={translateVoice}
                    onChange={(e) => setTranslateVoice(e.target.value)}
                    disabled={translateConnected}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                  >
                    <option value="mirror">Mirror Speaker Voice</option>
                    {PRESET_VOICES.map((v) => (
                      <option key={v} value={v}>
                        Preset: {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {translateError && (
              <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                {translateError}
              </div>
            )}

            {!translateConnected ? (
              <button
                type="button"
                onClick={() => void startLiveTranslation()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Languages className="w-4 h-4" />
                <span>Start Live Translation</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRealtimeSession}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white"
              >
                <Square className="w-4 h-4" />
                <span>Stop Interpreter</span>
              </button>
            )}
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 min-h-[300px] flex flex-col">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-2.5 mb-3">
                Spoken Input Transcript
              </h3>
              {sourceLines.length === 0 ? (
                <p className="text-xs text-slate-500">Original speech transcription appears here.</p>
              ) : (
                <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300 overflow-y-auto">
                  {sourceLines.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 min-h-[300px] flex flex-col">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-2.5 mb-3">
                Translated Output ({targetLang.toUpperCase()})
              </h3>
              {translatedLines.length === 0 ? (
                <p className="text-xs text-slate-500">Real-time translated text & audio playback appears here.</p>
              ) : (
                <div className="space-y-2 text-xs text-slate-900 dark:text-slate-100 overflow-y-auto">
                  {translatedLines.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {studioTab === 'tts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form onSubmit={handleSynthesizeSpeech} className="lg:col-span-6 space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setTtsMode('single');
                  setTtsText(
                    'The DAG task scheduler detects cycles in linear time using Kahn topological sorting, grouping independent jobs into deterministic parallel execution waves.'
                  );
                }}
                className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                  ttsMode === 'single'
                    ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Single Speaker (Flash Lite TTS)
              </button>
              <button
                type="button"
                onClick={() => {
                  setTtsMode('dialogue');
                  setTtsText(
                    'Architect: Let us review the DAG scheduler patch before merging.\nReviewer: The topological sort is O(V+E), |yeah| and the deterministic tie-breaker prevents flaky CI tests.'
                  );
                }}
                className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors ${
                  ttsMode === 'dialogue'
                    ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Two-Speaker Dialogue (Flash TTS)
              </button>
            </div>

            {ttsMode === 'single' && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="tts-voice" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Voice
                  </label>
                  <select
                    id="tts-voice"
                    value={ttsVoice}
                    onChange={(e) => setTtsVoice(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                  >
                    {PRESET_VOICES.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="tts-style" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Delivery Style
                  </label>
                  <input
                    id="tts-style"
                    type="text"
                    value={ttsStyle}
                    onChange={(e) => setTtsStyle(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="tts-script" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {ttsMode === 'dialogue'
                  ? 'Script (Prefix lines with Architect: and Reviewer:)'
                  : 'Text to Synthesize'}
              </label>
              <textarea
                id="tts-script"
                rows={5}
                value={ttsText}
                onChange={(e) => setTtsText(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100"
              />
            </div>

            {ttsError && <p className="text-xs text-red-500">{ttsError}</p>}

            <button
              type="submit"
              disabled={ttsLoading || !ttsText.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
            >
              {ttsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              <span>{ttsLoading ? 'Synthesizing Audio...' : 'Generate WAV Audio'}</span>
            </button>
          </form>

          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 flex flex-col justify-center items-center text-center space-y-4">
            <Volume2 className="w-9 h-9 text-slate-300 dark:text-slate-600" />
            <div className="space-y-1">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                WAV Audio Playback
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {ttsModelUsed
                  ? `Synthesized with ${ttsModelUsed} (24kHz mono WAV)`
                  : 'Generate single-speaker narration or two-speaker code review audio.'}
              </p>
            </div>

            {ttsAudioUrl && (
              <audio controls src={ttsAudioUrl} className="w-full max-w-md" />
            )}
          </div>
        </div>
      )}
    </main>
  );
}
