import { GoogleGenAI, Type } from '@google/genai';

/**
 * One AI adapter, three providers.
 *
 * AI_PROVIDER selects gemini | openrouter | groq. The model and base URL come
 * from the environment, so switching provider is an env change, not a code
 * change. Every caller asks for either JSON (validated against a schema) or
 * plain text, so the difference between providers stays inside this file.
 *
 * With no key configured nothing crashes: callers get AiNotConfiguredError and
 * the deterministic parts of the product keep working.
 */

export type AiProviderName = 'gemini' | 'openrouter' | 'groq';

export interface JsonSchemaNode {
  type: 'object' | 'string' | 'boolean' | 'number' | 'array';
  description?: string;
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
  items?: JsonSchemaNode;
}

export interface AiConfig {
  provider: AiProviderName;
  model: string;
  baseUrl: string;
  apiKey: string;
}

export class AiNotConfiguredError extends Error {
  constructor(message = 'AI_NOT_CONFIGURED') {
    super(message);
    this.name = 'AiNotConfiguredError';
  }
}

const KEY_ENV: Record<AiProviderName, string> = {
  gemini: 'GEMINI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  groq: 'GROQ_API_KEY',
};

const DEFAULT_BASE_URL: Record<AiProviderName, string> = {
  gemini: '',
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
};

export function readAiConfig(): AiConfig | null {
  const raw = (process.env['AI_PROVIDER'] || 'gemini').trim().toLowerCase();
  if (raw !== 'gemini' && raw !== 'openrouter' && raw !== 'groq') {
    throw new Error(`AI_PROVIDER must be gemini, openrouter or groq (got "${raw}").`);
  }
  const provider = raw as AiProviderName;
  const apiKey = (process.env[KEY_ENV[provider]] || '').trim();
  if (!apiKey) return null;

  // The default has to be a model the provider actually serves: a made-up name
  // turns every call into a 404 from Google even when the key is fine.
  const model = (process.env['AI_MODEL'] || (provider === 'gemini' ? 'gemini-3.5-flash-lite' : '')).trim();
  if (!model) {
    throw new Error(`AI_MODEL must be set when AI_PROVIDER=${provider}.`);
  }
  const baseUrl = (process.env['AI_BASE_URL'] || DEFAULT_BASE_URL[provider]).replace(/\/+$/, '');

  return { provider, model, baseUrl, apiKey };
}

export function isAiConfigured(): boolean {
  try {
    return readAiConfig() !== null;
  } catch {
    return false;
  }
}

function toGeminiSchema(node: JsonSchemaNode): Record<string, unknown> {
  const map = {
    object: Type.OBJECT,
    string: Type.STRING,
    boolean: Type.BOOLEAN,
    number: Type.NUMBER,
    array: Type.ARRAY,
  } as const;
  const result: Record<string, unknown> = { type: map[node.type] };
  if (node.description) result['description'] = node.description;
  if (node.required) result['required'] = node.required;
  if (node.items) result['items'] = toGeminiSchema(node.items);
  if (node.properties) {
    result['properties'] = Object.fromEntries(
      Object.entries(node.properties).map(([key, value]) => [key, toGeminiSchema(value)])
    );
  }
  return result;
}

async function geminiJson(config: AiConfig, prompt: string, system: string | undefined, schema: JsonSchemaNode): Promise<string> {
  const client = new GoogleGenAI({ apiKey: config.apiKey });
  const response = await client.models.generateContent({
    model: config.model,
    contents: prompt,
    config: {
      ...(system ? { systemInstruction: system } : {}),
      responseMimeType: 'application/json',
      responseSchema: toGeminiSchema(schema) as never,
    },
  });
  return (response.text ?? '').trim();
}

async function geminiText(config: AiConfig, prompt: string, system: string | undefined): Promise<string> {
  const client = new GoogleGenAI({ apiKey: config.apiKey });
  const response = await client.models.generateContent({
    model: config.model,
    contents: prompt,
    ...(system ? { config: { systemInstruction: system } } : {}),
  });
  return (response.text ?? '').trim();
}

async function openAiCompatible(
  config: AiConfig,
  prompt: string,
  system: string | undefined,
  jsonMode: boolean
): Promise<string> {
  const messages: Array<{ role: string; content: string }> = [];
  if (system) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: prompt });

  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      temperature: 0.3,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: string } }>;
  };
  if (!response.ok) {
    throw new Error(data.error?.message || `AI provider returned ${response.status}.`);
  }
  return (data.choices?.[0]?.message?.content ?? '').trim();
}

function parseJson(raw: string): unknown {
  const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error('AI_BAD_JSON: the model did not return valid JSON.');
  }
}

export async function generateJson(input: {
  prompt: string;
  schema: JsonSchemaNode;
  system?: string;
}): Promise<Record<string, unknown>> {
  const config = readAiConfig();
  if (!config) throw new AiNotConfiguredError();

  const raw =
    config.provider === 'gemini'
      ? await geminiJson(config, input.prompt, input.system, input.schema)
      : await openAiCompatible(config, input.prompt, input.system, true);

  if (!raw) throw new Error('AI_EMPTY_RESPONSE');
  const parsed = parseJson(raw);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('AI_BAD_JSON: expected a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

export async function generateText(input: { prompt: string; system?: string }): Promise<string> {
  const config = readAiConfig();
  if (!config) throw new AiNotConfiguredError();

  const raw =
    config.provider === 'gemini'
      ? await geminiText(config, input.prompt, input.system)
      : await openAiCompatible(config, input.prompt, input.system, false);

  if (!raw) throw new Error('AI_EMPTY_RESPONSE');
  return raw;
}
