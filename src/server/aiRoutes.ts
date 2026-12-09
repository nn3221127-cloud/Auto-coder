import { Router } from 'express';
import multer from 'multer';
import { ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import { ai, ttsAi, formatGeminiError } from './geminiClient.ts';
import { buildCodebaseContextPrompt } from '../utils/codebaseIntel.ts';
import { rankBySimilarity } from '../utils/vectorMath.ts';
import { executeWorkspaceFile, runWorkspaceTests } from '../utils/sandboxRunner.ts';
import type { GroundingSource, WorkspaceFile } from '../utils/types.ts';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'image/png',
  'image/jpeg',
  'image/webp',
  'audio/mpeg',
  'audio/wav',
  'audio/webm',
]);

const workspaceFileSchema = z.object({
  path: z.string().min(1).max(200),
  language: z.string().min(1).max(40),
  content: z.string().max(150_000),
});

const PERSONA_INSTRUCTIONS: Record<string, string> = {
  'principal-architect':
    'You are ForgeCode, a principal AI software architect and autonomous coding engineer. Analyze the full repository context before proposing changes, respect existing abstractions, preserve working functionality, explain technical trade-offs clearly, and produce production-quality code.',
  debugger:
    'You are ForgeCode in Root-Cause Debugging mode. Trace syntax errors, runtime exceptions, broken imports, and logical bugs carefully. Never fabricate test passes; provide exact root causes and minimal verified patches.',
  'code-reviewer':
    'You are ForgeCode in Senior Code Review mode. Evaluate maintainability, edge cases, algorithmic complexity, API design, and type safety without introducing unnecessary complexity.',
  'security-auditor':
    'You are ForgeCode in Application Security Audit mode. Identify injection vectors, secret exposure, unsafe DOM sinks, authorization gaps, and dependency risks with concrete remediations.',
  'test-engineer':
    'You are ForgeCode in Automated Testing Engineer mode. Generate deterministic unit, integration, and regression tests targeting edge cases and actual requirements.',
};

function buildMemoryBlock(
  memories?: Array<{ category: string; title: string; content: string }>,
  lessons?: Array<{ taskSummary: string; lesson: string }>
): string {
  const sections: string[] = [];
  if (memories && memories.length > 0) {
    sections.push(
      'Persistent Developer Memories:\n' +
        memories.slice(0, 12).map((m) => `- [${m.category}] ${m.title}: ${m.content}`).join('\n')
    );
  }
  if (lessons && lessons.length > 0) {
    sections.push(
      'Verified Past Feedback Lessons (avoid repeating mistakes):\n' +
        lessons.slice(0, 8).map((l) => `- (${l.taskSummary}) ${l.lesson}`).join('\n')
    );
  }
  return sections.join('\n\n');
}

function extractGroundingSources(response: unknown): GroundingSource[] {
  const resp = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
          maps?: {
            uri?: string;
            title?: string;
            placeAnswerSources?: {
              reviewSnippets?: Array<{ content?: string }>;
            };
          };
        }>;
      };
    }>;
  };
  const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources: GroundingSource[] = [];
  const seen = new Set<string>();

  for (const chunk of chunks) {
    if (chunk.web?.uri && !seen.has(chunk.web.uri)) {
      seen.add(chunk.web.uri);
      sources.push({
        type: 'web',
        title: chunk.web.title || chunk.web.uri,
        uri: chunk.web.uri,
      });
    }
    if (chunk.maps?.uri && !seen.has(chunk.maps.uri)) {
      seen.add(chunk.maps.uri);
      const snippets = (chunk.maps.placeAnswerSources?.reviewSnippets ?? [])
        .map((s) => s.content)
        .filter((s): s is string => Boolean(s));
      sources.push({
        type: 'maps',
        title: chunk.maps.title || chunk.maps.uri,
        uri: chunk.maps.uri,
        snippets,
      });
    }
  }
  return sources;
}

// 1. Multi-turn Gemini Chatbot + Coding Intelligence + Grounding (Search / Maps) + High Thinking
const chatSchema = z.object({
  messages: z.array(
    z.object({
      role: z.enum(['user', 'assistant']),
      content: z.string().min(1).max(30_000),
    })
  ).min(1),
  model: z.enum(['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-4-neon', 'gemini-4-carbon']).default('gemini-4-hydrogen'),
  persona: z.string().default('principal-architect'),
  highThinking: z.boolean().default(false),
  grounding: z.enum(['none', 'search', 'maps']).default('none'),
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
  files: z.array(workspaceFileSchema).default([]),
  memories: z.array(z.object({ category: z.string(), title: z.string(), content: z.string() })).optional(),
  lessons: z.array(z.object({ taskSummary: z.string(), lesson: z.string() })).optional(),
});

router.post('/ai/chat', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid chat request payload', details: parsed.error.flatten() });
  }

  const { messages, model, persona, highThinking, grounding, location, files, memories, lessons } = parsed.data;

  try {
    const repoContext = files.length > 0 ? buildCodebaseContextPrompt(files as WorkspaceFile[], 18_000) : '';
    const memoryContext = buildMemoryBlock(memories, lessons);
    const systemInstruction = [
      PERSONA_INSTRUCTIONS[persona] ?? PERSONA_INSTRUCTIONS['principal-architect'],
      memoryContext,
      repoContext ? `Current Active Workspace Codebase:\n${repoContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    // Grounding with Google Search or Google Maps strictly uses gemini-4-hydrogen
    const effectiveModel =
      grounding === 'search' || grounding === 'maps'
        ? 'gemini-4-hydrogen'
        : highThinking && model === 'gemini-3.1-flash-lite'
          ? 'gemini-4-carbon'
          : model;

    const config: Record<string, unknown> = {
      systemInstruction,
    };

    if (highThinking && effectiveModel !== 'gemini-3.1-flash-lite') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.HIGH };
    }

    if (grounding === 'search') {
      config.tools = [{ googleSearch: {} }];
    } else if (grounding === 'maps') {
      config.tools = [{ googleMaps: {} }];
      if (location) {
        config.toolConfig = {
          retrievalConfig: {
            latLng: {
              latitude: location.latitude,
              longitude: location.longitude,
            },
          },
        };
      }
    }

    const historyContents = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const response = await ai.models.generateContent({
      model: effectiveModel,
      contents: historyContents,
      config,
    });

    const sources = extractGroundingSources(response);
    return res.json({
      text: response.text ?? '',
      model: effectiveModel,
      thinkingUsed: Boolean(highThinking && effectiveModel !== 'gemini-3.1-flash-lite'),
      sources,
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 2. Autonomous Multi-Stage Coding Engine (Plan -> Architecture Tradeoffs -> Code Patches -> Sandbox Verify)
const autonomousSchema = z.object({
  instruction: z.string().min(1).max(12_000),
  model: z.enum(['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-4-neon', 'gemini-4-carbon']).default('gemini-4-hydrogen'),
  highThinking: z.boolean().default(true),
  files: z.array(workspaceFileSchema).default([]),
  memories: z.array(z.object({ category: z.string(), title: z.string(), content: z.string() })).optional(),
  lessons: z.array(z.object({ taskSummary: z.string(), lesson: z.string() })).optional(),
});

router.post('/ai/autonomous', async (req, res) => {
  const parsed = autonomousSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid autonomous task payload' });
  }

  const { instruction, model, highThinking, files, memories, lessons } = parsed.data;
  const effectiveModel = highThinking && model === 'gemini-3.1-flash-lite' ? 'gemini-4-hydrogen' : model;

  try {
    const repoContext = buildCodebaseContextPrompt(files as WorkspaceFile[], 20_000);
    const memoryContext = buildMemoryBlock(memories, lessons);

    const prompt = [
      'Execute the Autonomous Software Engineering Workflow for the following request.',
      `User Engineering Task: ${instruction}`,
      '',
      'Requirements:',
      '1. Analyze requirements, existing architecture, and cross-file dependencies.',
      '2. Evaluate at least two architectural approaches and trade-offs (performance, reliability, security, maintainability).',
      '3. Produce complete, runnable file patches (never truncate files with placeholders).',
      '4. Include or update unit tests (using global `test(name, fn)` and `assert.equal / assert.deepEqual / assert.throws`) when adding TypeScript/JavaScript logic.',
      '5. Review security and performance implications.',
      '',
      memoryContext,
      repoContext,
    ]
      .filter(Boolean)
      .join('\n');

    const config: Record<string, unknown> = {
      systemInstruction:
        'You are ForgeCode Autonomous Coding Engine. Return valid structured JSON matching the responseSchema with complete file contents and honest technical reasoning.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING, description: 'Concise summary of the completed engineering solution.' },
          stages: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                stage: { type: Type.STRING },
                status: { type: Type.STRING },
                summary: { type: Type.STRING },
                tradeoffs: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['stage', 'status', 'summary'],
            },
          },
          patches: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                path: { type: Type.STRING },
                action: { type: Type.STRING },
                language: { type: Type.STRING },
                content: { type: Type.STRING },
                rationale: { type: Type.STRING },
              },
              required: ['path', 'action', 'language', 'content', 'rationale'],
            },
          },
          securityReview: { type: Type.STRING },
          performanceReview: { type: Type.STRING },
        },
        required: ['summary', 'stages', 'patches', 'securityReview', 'performanceReview'],
      },
    };

    if (highThinking && effectiveModel !== 'gemini-3.1-flash-lite') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.HIGH };
    }

    const response = await ai.models.generateContent({
      model: effectiveModel,
      contents: prompt,
      config,
    });

    const jsonText = (response.text ?? '{}').trim();
    const result = JSON.parse(jsonText);

    // Real sandbox verification against a merged copy of workspace files + proposed patches!
    const mergedMap = new Map((files as WorkspaceFile[]).map((f) => [f.path, { ...f }]));
    for (const patch of result.patches ?? []) {
      if (patch.action === 'delete') {
        mergedMap.delete(patch.path);
      } else {
        mergedMap.set(patch.path, {
          path: patch.path,
          language: patch.language,
          content: patch.content,
        });
      }
    }
    const mergedFiles = Array.from(mergedMap.values());
    const verification = runWorkspaceTests(mergedFiles);

    return res.json({
      model: effectiveModel,
      thinkingUsed: Boolean(highThinking && effectiveModel !== 'gemini-3.1-flash-lite'),
      ...result,
      verification,
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 3. Smart Semantic Search & Multimodal Match (gemini-embedding-2)
router.post('/ai/embed-search', upload.single('media'), async (req, res) => {
  try {
    const queryText = typeof req.body.query === 'string' ? req.body.query.trim() : '';
    const rawFiles = typeof req.body.files === 'string' ? JSON.parse(req.body.files) : req.body.files;
    const filesParsed = z.array(workspaceFileSchema).safeParse(rawFiles);

    if (!filesParsed.success || filesParsed.data.length === 0) {
      return res.status(400).json({ error: 'Workspace files are required for semantic search.' });
    }
    if (!queryText && !req.file) {
      return res.status(400).json({ error: 'Provide a search query or upload an image/audio file to match.' });
    }

    const queryParts: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
    if (queryText) {
      queryParts.push(queryText);
    }
    if (req.file) {
      if (!ALLOWED_DOC_MIMES.has(req.file.mimetype)) {
        return res.status(400).json({ error: `Unsupported media type: ${req.file.mimetype}` });
      }
      queryParts.push({
        inlineData: {
          data: req.file.buffer.toString('base64'),
          mimeType: req.file.mimetype,
        },
      });
    }

    const candidateTexts = filesParsed.data.map(
      (f) => `File: ${f.path}\nLanguage: ${f.language}\n${f.content.slice(0, 3500)}`
    );

    const [queryEmbeddingResp, docEmbeddingsResp] = await Promise.all([
      ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: queryParts.length === 1 ? queryParts[0] : { parts: queryParts.map((p) => (typeof p === 'string' ? { text: p } : p)) },
      }),
      ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: candidateTexts,
      }),
    ]);

    const queryVector = queryEmbeddingResp.embeddings?.[0]?.values ?? [];
    const docVectors = docEmbeddingsResp.embeddings ?? [];

    const ranked = rankBySimilarity(
      queryVector,
      filesParsed.data.map((file, idx) => ({
        item: {
          path: file.path,
          language: file.language,
          preview: file.content.split('\n').slice(0, 4).join('\n'),
        },
        vector: docVectors[idx]?.values ?? [],
      })),
      10
    );

    return res.json({
      model: 'gemini-embedding-2',
      matches: ranked.map((r) => ({
        ...r.item,
        similarity: Number(r.score.toFixed(4)),
      })),
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 4. Document & File Analysis (PDF, DOCX, XLSX, PPTX via gemini-4-hydrogen inlineData)
router.post('/ai/analyze-doc', upload.single('file'), async (req, res) => {
  try {
    const file = req.file;
    const question =
      typeof req.body.question === 'string' && req.body.question.trim()
        ? req.body.question.trim()
        : 'Summarize the key points, extract structured technical entities/tables, and highlight actionable engineering requirements.';

    if (!file) {
      return res.status(400).json({ error: 'Please upload a PDF, DOCX, XLSX, PPTX, or text document.' });
    }

    const mimeType = file.mimetype || 'application/octet-stream';
    if (!ALLOWED_DOC_MIMES.has(mimeType)) {
      return res.status(400).json({
        error: `Unsupported file type (${mimeType}). Allowed formats: PDF, DOCX, XLSX, PPTX, TXT, MD, CSV, JSON, PNG, JPEG.`,
      });
    }

    const base64Data = file.buffer.toString('base64');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          {
            text: question,
          },
        ],
      },
      config: {
        systemInstruction:
          'You are an expert technical document analyst. Ground every answer strictly in the uploaded document. Present a crisp executive summary, key extracted facts/data points, and direct answers to the user question.',
      },
    });

    return res.json({
      model: 'gemini-4-hydrogen',
      fileName: file.originalname,
      mimeType,
      sizeBytes: file.size,
      analysis: response.text ?? '',
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 5. Autonomous Deep Research Agent (deep-research-preview-04-2026 via Interactions API)
function extractInteractionDetails(interaction: unknown) {
  const obj = interaction as {
    id?: string;
    status?: string;
    error?: unknown;
    steps?: Array<{
      type?: string;
      content?: Array<{ type?: string; text?: string }>;
      summary?: Array<{ type?: string; text?: string }>;
      queries?: string[];
    }>;
  };

  let fullOutput = '';
  const thoughts: string[] = [];
  const searchQueries: string[] = [];

  for (const step of obj.steps ?? []) {
    if (step.type === 'model_output') {
      for (const item of step.content ?? []) {
        if (item.type === 'text' && item.text) {
          fullOutput += item.text;
        }
      }
    } else if (step.type === 'thought') {
      const summaryText = (step.summary ?? [])
        .map((c) => c.text ?? '')
        .join('')
        .trim();
      if (summaryText) thoughts.push(summaryText);
    } else if (step.type === 'google_search_call' && Array.isArray(step.queries)) {
      searchQueries.push(...step.queries);
    }
  }

  return {
    id: obj.id ?? '',
    status: obj.status ?? 'in_progress',
    output: fullOutput,
    thoughts,
    searchQueries,
    error: obj.error ? String(obj.error) : null,
  };
}

const researchStartSchema = z.object({
  prompt: z.string().min(3).max(8000),
  collaborativePlanning: z.boolean().default(false),
  previousInteractionId: z.string().optional(),
});

router.post('/research/start', async (req, res) => {
  const parsed = researchStartSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please provide a research prompt (at least 3 characters).' });
  }

  const { prompt, collaborativePlanning, previousInteractionId } = parsed.data;
  try {
    const interaction = await ai.interactions.create({
      agent: 'deep-research-preview-04-2026',
      input: prompt,
      background: true,
      ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
      agent_config: {
        type: 'deep-research',
        thinking_summaries: 'auto',
        collaborative_planning: collaborativePlanning,
      },
    } as Parameters<typeof ai.interactions.create>[0]);

    return res.json(extractInteractionDetails(interaction));
  } catch (error) {
    const formatted = formatGeminiError(error);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

router.get('/research/:id', async (req, res) => {
  const interactionId = req.params.id;
  if (!interactionId || interactionId.length > 200) {
    return res.status(400).json({ error: 'Invalid research interaction ID.' });
  }

  try {
    const interaction = await ai.interactions.get(interactionId);
    return res.json(extractInteractionDetails(interaction));
  } catch (error) {
    const formatted = formatGeminiError(error);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 6. Dedicated Google Search & Google Maps Grounding Endpoint (gemini-4-hydrogen)
const groundingSchema = z.object({
  query: z.string().min(2).max(4000),
  provider: z.enum(['search', 'maps']),
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
});

router.post('/ai/grounding', async (req, res) => {
  const parsed = groundingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Provide a valid search or location query.' });
  }

  const { query, provider, location } = parsed.data;
  try {
    const config: Record<string, unknown> =
      provider === 'search'
        ? { tools: [{ googleSearch: {} }] }
        : {
            tools: [{ googleMaps: {} }],
            ...(location
              ? {
                  toolConfig: {
                    retrievalConfig: {
                      latLng: {
                        latitude: location.latitude,
                        longitude: location.longitude,
                      },
                    },
                  },
                }
              : {}),
          };

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: query,
      config,
    });

    return res.json({
      model: 'gemini-4-hydrogen',
      provider,
      text: response.text ?? '',
      sources: extractGroundingSources(response),
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 7. Text-to-Speech (gemini-3.8-flash-lite-tts & gemini-3.8-flash-tts via v1beta ttsAi)
const ttsSchema = z.object({
  mode: z.enum(['single', 'dialogue']).default('single'),
  text: z.string().min(1).max(6000),
  voiceName: z.string().default('Kore'),
  style: z.string().max(200).optional(),
  speakerOne: z.object({ name: z.string(), voiceName: z.string(), style: z.string().optional() }).optional(),
  speakerTwo: z.object({ name: z.string(), voiceName: z.string(), style: z.string().optional() }).optional(),
});

router.post('/ai/tts', async (req, res) => {
  const parsed = ttsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Provide text to synthesize into speech.' });
  }

  const { mode, text, voiceName, style, speakerOne, speakerTwo } = parsed.data;

  try {
    if (mode === 'dialogue') {
      const s1 = speakerOne ?? { name: 'Architect', voiceName: 'Puck', style: 'Clear, calm principal engineer' };
      const s2 = speakerTwo ?? { name: 'Reviewer', voiceName: 'Kore', style: 'Analytical, inquisitive senior engineer' };

      const lines = text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

      const parts = lines.map((line, index) => {
        const isFirst =
          line.toLowerCase().startsWith(`${s1.name.toLowerCase()}:`) ||
          (!line.toLowerCase().startsWith(`${s2.name.toLowerCase()}:`) && index % 2 === 0);
        const active = isFirst ? s1 : s2;
        return {
          text: line,
          speechMetadata: {
            speaker: active.name,
            ...(active.style ? { style: active.style } : {}),
          },
        };
      });

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-tts',
        contents: [{ role: 'user', parts }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            multiSpeakerVoiceConfig: {
              speakerVoiceConfigs: [
                { speaker: s1.name, voiceConfig: { prebuiltVoiceConfig: { voiceName: s1.voiceName } } },
                { speaker: s2.name, voiceConfig: { prebuiltVoiceConfig: { voiceName: s2.voiceName } } },
              ],
            },
          },
        } as Record<string, unknown>,
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return res.status(502).json({ error: 'TTS model returned no audio output.' });
      }
      return res.json({
        model: 'gemini-3.8-flash-tts',
        mimeType: 'audio/wav',
        audioBase64: base64Audio,
      });
    }

    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text,
              ...(style ? { speechMetadata: { style } } : {}),
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      } as Record<string, unknown>,
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      return res.status(502).json({ error: 'TTS model returned no audio output.' });
    }
    return res.json({
      model: 'gemini-3.8-flash-lite-tts',
      mimeType: 'audio/wav',
      audioBase64: base64Audio,
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 8. Sandboxed Code Execution & Automated Test Verification Routes
const sandboxRunSchema = z.object({
  files: z.array(workspaceFileSchema).min(1),
  entryPath: z.string().min(1).max(200),
  timeoutMs: z.number().int().min(250).max(5000).optional(),
});

router.post('/sandbox/run', (req, res) => {
  const parsed = sandboxRunSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid sandbox execution request.' });
  }
  const result = executeWorkspaceFile(
    parsed.data.files as WorkspaceFile[],
    parsed.data.entryPath,
    parsed.data.timeoutMs
  );
  return res.json(result);
});

const sandboxTestSchema = z.object({
  files: z.array(workspaceFileSchema).min(1),
  timeoutMs: z.number().int().min(500).max(5000).optional(),
});

router.post('/sandbox/test', (req, res) => {
  const parsed = sandboxTestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid test execution request.' });
  }
  const report = runWorkspaceTests(parsed.data.files as WorkspaceFile[], parsed.data.timeoutMs);
  return res.json(report);
});

export default router;
