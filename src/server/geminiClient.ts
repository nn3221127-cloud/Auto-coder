import { GoogleGenAI } from '@google/genai';

const USER_AGENT_HEADER = {
  headers: {
    'User-Agent': 'aistudio-build',
  },
};

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: USER_AGENT_HEADER,
});

// Live API (BidiGenerateContent) and /voices require v1beta on SDK 3.x.
export const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: USER_AGENT_HEADER,
});

// Gemini 3.8 TTS (speechMetadata and speechConfig) requires v1beta on SDK 3.x.
export const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: USER_AGENT_HEADER,
});

export function formatGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message:
        'This model or agent requires an authorized API key. Please check your Gemini API key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'API quota reached or paid-tier model selected. Switch to gemini-4-hydrogen or configure a billing-enabled API key in Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Requested Gemini model or resource was not found: ${raw}`,
    };
  }
  return {
    status: 500,
    message: raw || 'Gemini API request failed.',
  };
}
