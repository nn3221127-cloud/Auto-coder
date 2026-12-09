import type { Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  Behavior,
  InteractionStatus,
  Modality,
  ThinkingLevel,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import { liveAi, formatGeminiError } from './geminiClient.ts';

function safeSend(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

const THINKING_MAP: Record<string, ThinkingLevel> = {
  MINIMAL: ThinkingLevel.MINIMAL,
  LOW: ThinkingLevel.LOW,
  MEDIUM: ThinkingLevel.MEDIUM,
  HIGH: ThinkingLevel.HIGH,
};

const workspaceInspectTool: FunctionDeclaration = {
  name: 'inspectWorkspaceSummary',
  description: 'Inspects the currently open ForgeCode workspace summary provided by the client session.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      focus: {
        type: Type.STRING,
        description: 'Topic or file area to inspect (e.g., architecture, tests, security).',
      },
    },
    required: ['focus'],
  },
};

export function attachLiveWebSockets(server: HttpServer) {
  const liveWss = new WebSocketServer({ noServer: true });
  const translateWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const parsedUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);

    if (parsedUrl.pathname === '/ws/live') {
      liveWss.handleUpgrade(request, socket, head, (ws) => {
        liveWss.emit('connection', ws, request, parsedUrl);
      });
    } else if (parsedUrl.pathname === '/ws/translate') {
      translateWss.handleUpgrade(request, socket, head, (ws) => {
        translateWss.emit('connection', ws, request, parsedUrl);
      });
    } else {
      socket.destroy();
    }
  });

  // 1. Real-Time Voice Coding Conversations (gemini-4-live)
  liveWss.on('connection', async (clientWs: WebSocket, _req: unknown, parsedUrl: URL) => {
    const voiceName = parsedUrl.searchParams.get('voice') || 'Zephyr';
    const thinkingParam = (parsedUrl.searchParams.get('thinking') || 'MINIMAL').toUpperCase();
    const thinkingLevel = THINKING_MAP[thinkingParam] ?? ThinkingLevel.MINIMAL;
    let workspaceSummary = 'Active ForgeCode repository session.';

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    try {
      const useThinkingTools = thinkingLevel !== ThinkingLevel.MINIMAL;

      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          ...(useThinkingTools
            ? {
                thinkingConfig: { thinkingLevel },
                tools: [{ functionDeclarations: [workspaceInspectTool] }],
              }
            : {}),
          systemInstruction:
            'You are ForgeCode Live, a real-time senior software engineering voice partner. Give concise, high-signal architectural and debugging advice suitable for spoken dialogue.',
        },
        callbacks: {
          onopen: () => {
            safeSend(clientWs, { type: 'connected', model: 'gemini-4-live', voice: voiceName });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              safeSend(clientWs, { inputTranscript: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              safeSend(clientWs, { outputTranscript: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend(clientWs, { audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              safeSend(clientWs, { interrupted: true });
            }
            const status = content?.interactionStatus;
            if (status === InteractionStatus.IN_PROGRESS || status === InteractionStatus.IDLE) {
              safeSend(clientWs, { interactionStatus: status });
            }
            for (const call of message.toolCall?.functionCalls ?? []) {
              if (call.id && call.name) {
                session?.sendToolResponse({
                  functionResponses: [
                    {
                      id: call.id,
                      name: call.name,
                      response: { summary: workspaceSummary },
                    },
                  ],
                });
              }
            }
          },
          onerror: (err: unknown) => {
            const formatted = formatGeminiError(err);
            safeSend(clientWs, { error: formatted.message });
          },
          onclose: () => {
            safeSend(clientWs, { type: 'closed' });
          },
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      safeSend(clientWs, { error: formatted.message });
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session) return;
      try {
        const payload = JSON.parse(raw.toString()) as {
          audio?: string;
          text?: string;
          workspaceSummary?: string;
        };
        if (payload.workspaceSummary) {
          workspaceSummary = payload.workspaceSummary.slice(0, 4000);
          return;
        }
        if (payload.audio) {
          session.sendRealtimeInput({
            audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (payload.text) {
          session.sendRealtimeInput({ text: payload.text });
        }
      } catch (err) {
        console.error('Invalid /ws/live client message:', err);
      }
    });

    clientWs.on('close', () => {
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  // 2. Real-Time Speech-to-Speech Translation (gemini-4-live-translate)
  translateWss.on('connection', async (clientWs: WebSocket, _req: unknown, parsedUrl: URL) => {
    const targetLanguageCode = parsedUrl.searchParams.get('targetLang') || 'es';
    const voiceName = parsedUrl.searchParams.get('voice') || '';

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    try {
      session = await liveAi.live.connect({
        model: 'gemini-4-live-translate',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode,
            echoTargetLanguage: false,
          },
          ...(voiceName && voiceName !== 'mirror'
            ? {
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                },
              }
            : {}),
        } as Record<string, unknown>,
        callbacks: {
          onopen: () => {
            safeSend(clientWs, {
              type: 'connected',
              model: 'gemini-4-live-translate',
              targetLanguageCode,
            });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              safeSend(clientWs, { inputTranscript: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              safeSend(clientWs, { outputTranscript: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend(clientWs, { audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              safeSend(clientWs, { interrupted: true });
            }
          },
          onerror: (err: unknown) => {
            const formatted = formatGeminiError(err);
            safeSend(clientWs, { error: formatted.message });
          },
          onclose: () => {
            safeSend(clientWs, { type: 'closed' });
          },
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      safeSend(clientWs, { error: formatted.message });
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session) return;
      try {
        const payload = JSON.parse(raw.toString()) as { audio?: string };
        if (payload.audio) {
          session.sendRealtimeInput({
            audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch (err) {
        console.error('Invalid /ws/translate client message:', err);
      }
    });

    clientWs.on('close', () => {
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });
  });
}
