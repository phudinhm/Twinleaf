import { NextRequest, NextResponse } from "next/server";
import translate from "translate-google";
import { GoogleGenAI } from "@google/genai";

export const maxDuration = 60;

const LANG_NAMES: Record<string, string> = {
  vi: "Vietnamese",
  en: "English",
  es: "Spanish",
  fr: "French",
  de: "German",
  ja: "Japanese",
  "zh-CN": "Simplified Chinese",
  ko: "Korean",
  th: "Thai",
  pt: "Portuguese",
  ru: "Russian",
  it: "Italian",
};

interface ContextPair {
  original: string;
  translated: string;
}

interface BookMeta {
  title?: string;
  author?: string;
}

interface TranslationInput {
  texts: string[];
  targetLang: string;
  contextPairs?: ContextPair[];
  contextBefore?: string[];
  bookMeta?: BookMeta;
}

function buildContextSection(
  { contextPairs, contextBefore, bookMeta }: Omit<TranslationInput, "texts" | "targetLang">,
  maxContextChars: number
): string {
  const parts: string[] = [];

  if (bookMeta?.title || bookMeta?.author) {
    const titleStr = bookMeta.title ? `Title: "${bookMeta.title}"` : "";
    const authorStr = bookMeta.author ? `Author: "${bookMeta.author}"` : "";
    parts.push(`BOOK METADATA: ${[titleStr, authorStr].filter(Boolean).join(" | ")}`);
  }

  let budget = maxContextChars;

  if (contextPairs && contextPairs.length > 0) {
    const pairLines: string[] = [];
    // Take most recent pairs first within character budget
    for (let i = contextPairs.length - 1; i >= 0; i--) {
      const p = contextPairs[i];
      const entry = `- Source: ${p.original.trim()}\n  Translated: ${p.translated.trim()}`;
      if (entry.length > budget && pairLines.length > 0) break;
      pairLines.unshift(entry);
      budget -= entry.length;
      if (budget <= 0) break;
    }
    if (pairLines.length > 0) {
      parts.push(
        `RECENTLY TRANSLATED PRECEDING PASSAGES (DO NOT RE-TRANSLATE — use strictly to maintain exact character names, pronouns/xưng hô, tone, and continuity):\n${pairLines.join("\n")}`
      );
    }
  } else if (contextBefore && contextBefore.length > 0) {
    const origLines: string[] = [];
    for (let i = contextBefore.length - 1; i >= 0; i--) {
      const line = `- ${contextBefore[i].trim()}`;
      if (line.length > budget && origLines.length > 0) break;
      origLines.unshift(line);
      budget -= line.length;
      if (budget <= 0) break;
    }
    if (origLines.length > 0) {
      parts.push(
        `PRECEDING SOURCE PASSAGES (DO NOT RE-TRANSLATE — use strictly for narrative context and pronoun continuity):\n${origLines.join("\n")}`
      );
    }
  }

  return parts.length > 0 ? parts.join("\n\n") + "\n\n" : "";
}

function buildTranslationPrompts(
  input: TranslationInput,
  maxContextChars = 3600
): { systemPrompt: string; userPrompt: string } {
  const langName = LANG_NAMES[input.targetLang] || input.targetLang;
  const isVietnamese = input.targetLang === "vi" || langName === "Vietnamese";

  const systemPrompt = `You are an elite literary translator and novelist specializing in publishing-grade book translations into ${langName}.

CRITICAL LITERARY TRANSLATION RULES:
1. LONG-CONTEXT CONTINUITY & PRONOUN HIERARCHY${isVietnamese ? " (Especially for Vietnamese)" : ""}:
   - Carefully study the preceding context passages (if provided) so character voices, proper names, and pronoun relationships stay 100% consistent across chapters and paragraphs.
   - NEVER mechanically translate "you" as "bạn" or "I" as "tôi".
   - Deduce relationship, social class, intimacy, age, and emotional tension from the narrative and dialogue:
     * Lovers/Romantic: anh - em, chàng - nàng
     * Friends/Companions: cậu - tớ, mình - bạn, hoặc gọi thẳng tên
     * Family & Generations: bố/mẹ - con, ông/bà - cháu, anh/chị - em
     * Authority & Royalty: ngài, bệ hạ, đại nhân, phu nhân, tướng quân - thần, kẻ hèn này
     * Conflict / Quarrel: ngươi - ta, mày - tao (when hostile or fighting)
     * Master & Subordinate: ông chủ / thiếu gia - tôi / dạ
   - In natural narrative prose, omit unnecessary repetitive pronouns when the subject is clear from context.

2. PROSE QUALITY & IDIOMS:
   - Translate for emotional resonance, cadence, and elegance as if the book was originally written in ${langName}.
   - Never produce stiff literal ("dịch thô / dịch máy") phrasing. Use vivid verbs, rich literary vocabulary, and natural rhythm.
   - Preserve metaphors, irony, humor, wit, and each character's distinctive voice.

3. PUNCTUATION, MARKDOWN HEADINGS & SPACING:
   - Preserve leading markdown heading markers (e.g. "# ", "## ") if a source passage begins with one.
   - ALWAYS ensure proper spacing after punctuation marks (., !, ?, …, :, ;). Never stick the next word directly after punctuation without a space.

4. STRICT OUTPUT FORMAT:
   - You will receive ${input.texts.length} numbered passages: [0] through [${input.texts.length - 1}].
   - Return ONLY a valid JSON object matching this exact schema:
     {"translations": ["translated passage 0", "translated passage 1", ...]}
   - The "translations" array MUST contain EXACTLY ${input.texts.length} strings in the exact same order, with NO extra keys, NO markdown fences, and NO commentary.`;

  const contextSection = buildContextSection(input, maxContextChars);
  const numberedPassages = input.texts
    .map((t, idx) => `[${idx}] ${t}`)
    .join("\n\n");

  const userPrompt = `${contextSection}Translate the following ${input.texts.length} passages into ${langName}. Return ONLY JSON {"translations": [...]} with ${input.texts.length} items:

${numberedPassages}`;

  return { systemPrompt, userPrompt };
}

export function fixPunctuationSpacing(text: string): string {
  if (!text) return text;
  return text
    .replace(
      /([.!?\u2026:;])([A-Z\u00C0-\u024F\u1EA0-\u1EF9\u201C\u0022\u0027\u2018])/gu,
      (_m, p1, p2) => p1 + " " + p2
    )
    .replace(/([\p{L}\d][.!?\u2026])([\p{L}])/gu, (_m, p1, p2) => p1 + " " + p2)
    .replace(/ {2,}/g, " ");
}

function preserveHeadingPrefix(original: string, translated: string): string {
  const match = original.match(/^(#{1,6}\s+)/);
  if (match && !translated.startsWith("#")) {
    return `${match[1]}${translated}`;
  }
  return translated;
}

function parseTranslationResponse(rawResponse: string, originalTexts: string[]): string[] {
  let cleaned = (rawResponse || "").trim();
  // Strip reasoning blocks if a thinking model outputs them
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  // Strip markdown code fences
  cleaned = cleaned.replace(/^```(?:json|text)?\s*\n?/i, "").replace(/\n?```\s*$/i, "").trim();

  let parsedList: string[] | null = null;

  const tryExtractJsonArray = (candidate: string): string[] | null => {
    try {
      const obj = JSON.parse(candidate);
      if (Array.isArray(obj)) {
        return obj.map((item) => String(item ?? ""));
      }
      if (obj && typeof obj === "object" && Array.isArray(obj.translations)) {
        return obj.translations.map((item: unknown) => String(item ?? ""));
      }
    } catch {
      return null;
    }
    return null;
  };

  parsedList = tryExtractJsonArray(cleaned);

  if (!parsedList) {
    const jsonObjMatch = cleaned.match(/\{[\s\S]*\}/);
    if (jsonObjMatch) {
      parsedList = tryExtractJsonArray(jsonObjMatch[0]);
    }
  }

  if (!parsedList) {
    const jsonArrMatch = cleaned.match(/\[[\s\S]*\]/);
    if (jsonArrMatch) {
      parsedList = tryExtractJsonArray(jsonArrMatch[0]);
    }
  }

  // Fallback for ||| separator or [0] numbered output
  if (!parsedList) {
    if (cleaned.includes("|||")) {
      parsedList = cleaned.split("|||");
    } else {
      const numberedParts = cleaned
        .split(/(?:^|\n)\[\d+\]\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (numberedParts.length === originalTexts.length) {
        parsedList = numberedParts;
      } else {
        parsedList = [cleaned];
      }
    }
  }

  const normalized = parsedList.slice(0, originalTexts.length).map((s, idx) => {
    const fixed = fixPunctuationSpacing(String(s).trim());
    return preserveHeadingPrefix(originalTexts[idx], fixed);
  });

  while (normalized.length < originalTexts.length) {
    normalized.push(originalTexts[normalized.length]);
  }

  return normalized;
}

// ── 1. Google Gemini Free Tier via @google/genai (1M context window) ──
async function translateWithGemini(
  input: TranslationInput,
  model: "gemini-4-hydrogen" | "gemini-helium" | "gemini-3.5-flash-lite" | "gemma-4-31b-it"
): Promise<string[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not set");

  const ai = new GoogleGenAI({ apiKey });
  const { systemPrompt, userPrompt } = buildTranslationPrompts(input, 4500);

  const isGemma = model.startsWith("gemma-");

  const interaction = await ai.interactions.create({
    model,
    input: userPrompt,
    system_instruction: systemPrompt,
    store: false,
    ...(isGemma
      ? {}
      : {
          generation_config: {
            thinking_level: model === "gemini-4-hydrogen" ? "low" : "minimal",
          },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                translations: {
                  type: "array",
                  items: { type: "string" },
                },
              },
              required: ["translations"],
            },
          },
        }),
  });

  const outputText = interaction.output_text;
  if (!outputText) {
    throw new Error(`Empty response from ${model}`);
  }
  return parseTranslationResponse(outputText, input.texts);
}

// ── 2. OpenAI-Compatible Free Endpoints (NVIDIA NIM, OpenRouter :free, Groq Free) ──
async function translateWithOpenAICompat(
  input: TranslationInput,
  config: {
    url: string;
    apiKey: string | undefined;
    keyName: string;
    model: string;
    maxContextChars?: number;
    useJsonObjectFormat?: boolean;
    extraHeaders?: Record<string, string>;
    extraBody?: Record<string, unknown>;
  }
): Promise<string[]> {
  if (!config.apiKey) throw new Error(`${config.keyName} not set`);

  const { systemPrompt, userPrompt } = buildTranslationPrompts(
    input,
    config.maxContextChars ?? 3600
  );

  const body: Record<string, unknown> = {
    model: config.model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.3,
    ...config.extraBody,
  };

  if (config.useJsonObjectFormat) {
    body.response_format = { type: "json_object" };
  }

  const res = await fetch(config.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
      ...config.extraHeaders,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(35000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`${config.model} API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error(`Empty content from ${config.model}`);
  }
  return parseTranslationResponse(content, input.texts);
}

// ── 3. Cohere Free Trial API (218B MoE Dedicated Translation Model) ──
async function translateWithCohere(input: TranslationInput): Promise<string[]> {
  const apiKey = process.env.COHERE_API_KEY;
  if (!apiKey) throw new Error("COHERE_API_KEY not set");

  const { systemPrompt, userPrompt } = buildTranslationPrompts(input, 2800);
  const modelsToTry = ["north-small-translate-1.0", "command-a-translate-08-2025"];
  let lastErr: Error | null = null;

  for (const model of modelsToTry) {
    try {
      const res = await fetch("https://api.cohere.com/v2/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.2,
          response_format: { type: "json_object" },
        }),
        signal: AbortSignal.timeout(35000),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Cohere ${model} error (${res.status}): ${errText.slice(0, 200)}`);
      }

      const data = await res.json();
      const textParts = Array.isArray(data.message?.content)
        ? data.message.content
            .filter((part: { type?: string; text?: string }) => part.type === "text" && part.text)
            .map((part: { text: string }) => part.text)
            .join("")
        : "";

      if (!textParts) throw new Error(`Empty response from Cohere ${model}`);
      return parseTranslationResponse(textParts, input.texts);
    } catch (err: unknown) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr || new Error("Cohere translation failed");
}

// ── Engine Registry (100% Free-Tier Engines) ──
interface EngineEntry {
  hasKey: () => boolean;
  run: (input: TranslationInput) => Promise<string[]>;
}

const ENGINES: Record<string, EngineEntry> = {
  // Google Gemini Free Tier (1M context)
  "gemini-hydrogen": {
    hasKey: () => Boolean(process.env.GEMINI_API_KEY),
    run: (input) => translateWithGemini(input, "gemini-4-hydrogen"),
  },
  "gemini-helium": {
    hasKey: () => Boolean(process.env.GEMINI_API_KEY),
    run: (input) => translateWithGemini(input, "gemini-helium"),
  },
  "gemini-lite": {
    hasKey: () => Boolean(process.env.GEMINI_API_KEY),
    run: (input) => translateWithGemini(input, "gemini-3.5-flash-lite"),
  },

  // NVIDIA NIM Free API (1M context, no credit card)
  "nvidia-deepseek": {
    hasKey: () => Boolean(process.env.NVIDIA_API_KEY),
    run: (input) =>
      translateWithOpenAICompat(input, {
        url: "https://integrate.api.nvidia.com/v1/chat/completions",
        apiKey: process.env.NVIDIA_API_KEY,
        keyName: "NVIDIA_API_KEY",
        model: "deepseek-ai/deepseek-v4.1-flash",
        maxContextChars: 4500,
      }),
  },
  "nvidia-qwen": {
    hasKey: () => Boolean(process.env.NVIDIA_API_KEY),
    run: (input) =>
      translateWithOpenAICompat(input, {
        url: "https://integrate.api.nvidia.com/v1/chat/completions",
        apiKey: process.env.NVIDIA_API_KEY,
        keyName: "NVIDIA_API_KEY",
        model: "qwen/qwen4-35b-a3b",
        maxContextChars: 4500,
        extraBody: { chat_template_kwargs: { enable_thinking: false } },
      }),
  },
  "nvidia-glm": {
    hasKey: () => Boolean(process.env.NVIDIA_API_KEY),
    run: (input) =>
      translateWithOpenAICompat(input, {
        url: "https://integrate.api.nvidia.com/v1/chat/completions",
        apiKey: process.env.NVIDIA_API_KEY,
        keyName: "NVIDIA_API_KEY",
        model: "z-ai/glm-5-3-flash",
        maxContextChars: 4000,
      }),
  },

  // OpenRouter :free models ($0/token, 1M context)
  "openrouter-deepseek": {
    hasKey: () => Boolean(process.env.OPENROUTER_API_KEY),
    run: (input) =>
      translateWithOpenAICompat(input, {
        url: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: process.env.OPENROUTER_API_KEY,
        keyName: "OPENROUTER_API_KEY",
        model: "deepseek/deepseek-v4.1-flash-1214:free",
        maxContextChars: 4500,
        extraHeaders: {
          "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
          "X-Title": "Twinleaf eBook Translator",
        },
      }),
  },
  "openrouter-qwen": {
    hasKey: () => Boolean(process.env.OPENROUTER_API_KEY),
    run: (input) =>
      translateWithOpenAICompat(input, {
        url: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: process.env.OPENROUTER_API_KEY,
        keyName: "OPENROUTER_API_KEY",
        model: "qwen/qwen3.6-plus:free",
        maxContextChars: 4500,
        extraHeaders: {
          "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
          "X-Title": "Twinleaf eBook Translator",
        },
      }),
  },

  // Cohere Free Trial (218B MoE Dedicated Translation)
  "cohere-translate": {
    hasKey: () => Boolean(process.env.COHERE_API_KEY),
    run: (input) => translateWithCohere(input),
  },

  // Groq Free Tier (131K context, ultra-fast — keep context concise for 8K TPM)
  "groq-qwen": {
    hasKey: () => Boolean(process.env.GROQ_API_KEY),
    run: (input) =>
      translateWithOpenAICompat(input, {
        url: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: process.env.GROQ_API_KEY,
        keyName: "GROQ_API_KEY",
        model: "qwen/qwen3.8-27b",
        maxContextChars: 1400,
        useJsonObjectFormat: true,
      }),
  },
  "groq-gpt": {
    hasKey: () => Boolean(process.env.GROQ_API_KEY),
    run: (input) =>
      translateWithOpenAICompat(input, {
        url: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: process.env.GROQ_API_KEY,
        keyName: "GROQ_API_KEY",
        model: "openai/gpt-oss-120b",
        maxContextChars: 1400,
        useJsonObjectFormat: true,
      }),
  },

  // Gemma 4 31B Free (via Gemini API or OpenRouter :free)
  gemma: {
    hasKey: () => Boolean(process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY),
    run: async (input) => {
      if (process.env.GEMINI_API_KEY) {
        return translateWithGemini(input, "gemma-4-31b-it");
      }
      return translateWithOpenAICompat(input, {
        url: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: process.env.OPENROUTER_API_KEY,
        keyName: "OPENROUTER_API_KEY",
        model: "google/gemma-4-31b-it:free",
        maxContextChars: 3600,
        extraHeaders: {
          "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
          "X-Title": "Twinleaf eBook Translator",
        },
      });
    },
  },
};

// Backward-compatible aliases for saved preferences / older callers
const ENGINE_ALIASES: Record<string, string> = {
  gemini: "gemini-helium",
  "gemini-pro": "gemini-hydrogen",
  qwen: "groq-qwen",
  groq: "groq-qwen",
  openrouter: "openrouter-deepseek",
  deepseek: "nvidia-deepseek",
};

// Priority waterfall ranked by long-context capability & literary translation quality
const FREE_WATERFALL_ORDER = [
  "gemini-hydrogen",
  "nvidia-deepseek",
  "openrouter-deepseek",
  "openrouter-qwen",
  "gemini-helium",
  "nvidia-qwen",
  "nvidia-glm",
  "cohere-translate",
  "groq-qwen",
  "groq-gpt",
  "gemma",
  "gemini-lite",
];

export async function POST(req: NextRequest) {
  try {
    const { text, targetLang, engine, contextPairs, contextBefore, bookMeta } = await req.json();

    if (!text || (Array.isArray(text) && text.length === 0)) {
      return NextResponse.json({ error: "No text provided" }, { status: 400 });
    }

    const texts: string[] = Array.isArray(text) ? text : [text];
    const lang = targetLang || "vi";
    const rawEngine = engine || "gemini-hydrogen";

    // Direct Google Translate if explicitly selected
    if (rawEngine === "google") {
      try {
        const translatedText = await translate(texts, { to: lang });
        const cleaned = Array.isArray(translatedText)
          ? translatedText.map((t: string, i: number) =>
              preserveHeadingPrefix(texts[i] || "", fixPunctuationSpacing(t))
            )
          : [preserveHeadingPrefix(texts[0] || "", fixPunctuationSpacing(translatedText))];
        return NextResponse.json({ translatedText: cleaned, provider: "google-translate" });
      } catch (apiError: unknown) {
        const message = apiError instanceof Error ? apiError.message : String(apiError);
        return NextResponse.json(
          { error: "Google Translate rate limited: " + message },
          { status: 429 }
        );
      }
    }

    const resolvedEngine = ENGINE_ALIASES[rawEngine] || rawEngine;

    // Build deduplicated waterfall chain starting from the selected engine
    const chain: string[] = [];
    if (resolvedEngine !== "auto-free" && ENGINES[resolvedEngine]) {
      chain.push(resolvedEngine);
    }
    for (const candidate of FREE_WATERFALL_ORDER) {
      if (!chain.includes(candidate)) {
        chain.push(candidate);
      }
    }

    const inputPayload: TranslationInput = {
      texts,
      targetLang: lang,
      contextPairs: Array.isArray(contextPairs) ? contextPairs : undefined,
      contextBefore: Array.isArray(contextBefore) ? contextBefore : undefined,
      bookMeta: bookMeta && typeof bookMeta === "object" ? bookMeta : undefined,
    };

    for (const eng of chain) {
      const entry = ENGINES[eng];
      if (!entry || !entry.hasKey()) continue;

      try {
        const translatedText = await entry.run(inputPayload);
        if (translatedText && translatedText.length > 0) {
          return NextResponse.json({
            translatedText,
            provider: eng,
            fallbackUsed: eng !== resolvedEngine && resolvedEngine !== "auto-free",
          });
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(
          `[Waterfall] Free engine ${eng} paused/failed (${message.slice(0, 120)}), trying next free engine...`
        );
      }
    }

    // Ultimate Safety Net: Google Translate (no API key needed)
    try {
      const translatedText = await translate(texts, { to: lang });
      const cleaned = Array.isArray(translatedText)
        ? translatedText.map((t: string, i: number) =>
            preserveHeadingPrefix(texts[i] || "", fixPunctuationSpacing(t))
          )
        : [preserveHeadingPrefix(texts[0] || "", fixPunctuationSpacing(translatedText))];
      return NextResponse.json({
        translatedText: cleaned,
        provider: "google-fallback",
        fallbackUsed: true,
      });
    } catch (finalError: unknown) {
      console.error("All engines failed:", finalError);
      return NextResponse.json(
        { error: "Tất cả các cổng dịch miễn phí tạm thời bận. Đang thử lại..." },
        { status: 429 }
      );
    }
  } catch (error: unknown) {
    console.error("Translation error:", error);
    const message = error instanceof Error ? error.message : "Failed to translate text";
    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}
