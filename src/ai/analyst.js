import Groq from 'groq-sdk';
import { GoogleGenAI } from '@google/genai';

/**
 * AI analysis is advisory only: this module can read structured mashup data and
 * answer questions about it. It has no tools and never mutates anything.
 */

export class AiUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AiUnavailableError';
  }
}

const SYSTEM_INSTRUCTION = [
  'You are an assistant that analyses Codeforces mashup contests.',
  'You receive structured data about a mashup: its title, duration, participant',
  'count and its problems (slot, rating, tags, global solved count).',
  'Answer questions about difficulty balance, progression, and suitable duration.',
  'Be concise and concrete. You are advisory only: you cannot create, edit or',
  'replace anything, and you must not pretend to.',
].join(' ');

/** True when at least one provider has an API key available. */
export function isAiConfigured(config, env = process.env) {
  if (!config.ai?.enabled) return false;
  return Boolean(env[config.ai.apiKeyEnv] || env[config.ai.fallbackApiKeyEnv]);
}

async function askGroq({ apiKey, model, messages }) {
  const groq = new Groq({ apiKey });
  const completion = await groq.chat.completions.create({
    model,
    temperature: 0.4,
    messages: [{ role: 'system', content: SYSTEM_INSTRUCTION }, ...messages],
  });

  const text = completion.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Groq returned an empty response');
  return text;
}

async function askGemini({ apiKey, model, messages }) {
  const ai = new GoogleGenAI({ apiKey });
  const contents = messages.map((message) => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: message.content }],
  }));

  const response = await ai.models.generateContent({
    model,
    contents,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature: 0.4,
    },
  });

  const text = response.text?.trim();
  if (!text) throw new Error('Gemini returned an empty response');
  return text;
}

/**
 * Ask the model a question about a mashup.
 *
 * Groq is tried first; if it fails for any reason (missing key, rate limit,
 * network error), Gemini is used as a fallback. Returns the answer together
 * with the provider that produced it.
 */
export async function ask({ config, context, question, history = [], env = process.env }) {
  if (!config.ai?.enabled) {
    throw new AiUnavailableError('AI analysis is disabled (set ai.enabled = true)');
  }

  const messages = [
    { role: 'user', content: `Mashup data (JSON):\n${JSON.stringify(context, null, 2)}` },
    ...history,
    { role: 'user', content: question },
  ];

  const failures = [];

  const groqKey = env[config.ai.apiKeyEnv];
  if (groqKey) {
    try {
      const text = await askGroq({ apiKey: groqKey, model: config.ai.model, messages });
      return { text, provider: 'groq', model: config.ai.model };
    } catch (error) {
      failures.push(`groq (${config.ai.model}): ${error.message}`);
    }
  } else {
    failures.push(`groq: missing ${config.ai.apiKeyEnv}`);
  }

  const geminiKey = env[config.ai.fallbackApiKeyEnv];
  if (geminiKey) {
    try {
      const text = await askGemini({
        apiKey: geminiKey,
        model: config.ai.fallbackModel,
        messages,
      });
      return { text, provider: 'gemini', model: config.ai.fallbackModel };
    } catch (error) {
      failures.push(`gemini (${config.ai.fallbackModel}): ${error.message}`);
    }
  } else {
    failures.push(`gemini: missing ${config.ai.fallbackApiKeyEnv}`);
  }

  throw new AiUnavailableError(`AI analysis failed.\n  ${failures.join('\n  ')}`);
}
