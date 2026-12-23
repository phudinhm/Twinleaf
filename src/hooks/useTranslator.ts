"use client";
import { useState, useCallback, useRef } from "react";
import { BookChunk } from "@/types";

const LONG_CONTEXT_ENGINES = new Set([
  "auto-free",
  "gemini-hydrogen",
  "gemini-helium",
  "gemini-lite",
  "gemini",
  "gemini-pro",
  "nvidia-deepseek",
  "nvidia-qwen",
  "nvidia-glm",
  "openrouter-deepseek",
  "openrouter-qwen",
  "openrouter",
  "deepseek",
  "gemma",
]);

const CONTEXT_WINDOW_CHUNKS = 6;
const MAX_RETRIES = 2;

export interface BookMeta {
  title?: string;
  author?: string;
}

export function useTranslator() {
  const [isTranslating, setIsTranslating] = useState(false);
  const [progress, setProgress] = useState(0);
  const abortRef = useRef(false);

  const translateChunks = useCallback(
    async (
      initialChunks: BookChunk[],
      targetLang: string,
      engine: string,
      onUpdate: (chunks: BookChunk[]) => void,
      bookMeta?: BookMeta
    ) => {
      setIsTranslating(true);
      setProgress(0);
      abortRef.current = false;

      const batchSize = LONG_CONTEXT_ENGINES.has(engine) ? 8 : 5;
      const currentChunks = [...initialChunks];
      let completed = 0;

      type Batch = { indices: number[]; texts: string[] };
      const allBatches: Batch[] = [];

      for (let i = 0; i < currentChunks.length; i += batchSize) {
        const batch: Batch = { indices: [], texts: [] };
        for (let j = 0; j < batchSize && i + j < currentChunks.length; j++) {
          const idx = i + j;
          const chunk = currentChunks[idx];
          if (!chunk.original.trim() || chunk.original.match(/^[-_*]{3,}$/)) {
            completed++;
          } else {
            batch.indices.push(idx);
            batch.texts.push(chunk.original);
          }
        }
        if (batch.texts.length > 0) allBatches.push(batch);
      }

      // Sequential sliding-window translation so every batch inherits
      // the exact character names, pronouns, and literary tone from preceding chunks.
      for (const batch of allBatches) {
        if (abortRef.current) break;

        const firstIdx = batch.indices[0];
        const contextPairs: Array<{ original: string; translated: string }> = [];
        const contextBefore: string[] = [];

        for (
          let k = Math.max(0, firstIdx - CONTEXT_WINDOW_CHUNKS);
          k < firstIdx;
          k++
        ) {
          const prev = currentChunks[k];
          if (!prev?.original.trim() || prev.original.match(/^[-_*]{3,}$/)) continue;
          contextBefore.push(prev.original);
          if (prev.translated && !prev.translated.startsWith("[")) {
            contextPairs.push({
              original: prev.original,
              translated: prev.translated,
            });
          }
        }

        let translatedList: string[] | null = null;

        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
          if (abortRef.current) break;

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 65000);

          try {
            const res = await fetch("/api/translate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                text: batch.texts,
                targetLang,
                engine,
                contextPairs: contextPairs.length > 0 ? contextPairs : undefined,
                contextBefore: contextBefore.length > 0 ? contextBefore : undefined,
                bookMeta,
              }),
              signal: controller.signal,
            });

            clearTimeout(timeoutId);

            if (!res.ok) {
              const errData = await res.json().catch(() => ({}));
              throw new Error(errData.error || `HTTP ${res.status}`);
            }

            const { translatedText } = await res.json();
            translatedList = Array.isArray(translatedText)
              ? translatedText
              : [translatedText];
            break;
          } catch (err: unknown) {
            clearTimeout(timeoutId);
            console.warn(
              `Batch attempt ${attempt + 1} failed:`,
              err instanceof Error ? err.message : String(err)
            );
            if (attempt < MAX_RETRIES && !abortRef.current) {
              await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
            }
          }
        }

        if (translatedList) {
          batch.indices.forEach((chunkIdx, arrayIdx) => {
            currentChunks[chunkIdx] = {
              ...currentChunks[chunkIdx],
              translated: translatedList![arrayIdx] ?? "[Missing]",
            };
            completed++;
          });
        } else {
          batch.indices.forEach((chunkIdx) => {
            currentChunks[chunkIdx] = {
              ...currentChunks[chunkIdx],
              translated: "[Lỗi dịch đoạn này — thử tải lại]",
            };
            completed++;
          });
        }

        const pct = Math.min(
          100,
          Math.round((completed / Math.max(1, currentChunks.length)) * 100)
        );
        setProgress(pct);
        onUpdate([...currentChunks]);
      }

      setProgress(100);
      setIsTranslating(false);
    },
    []
  );

  const abort = useCallback(() => {
    abortRef.current = true;
  }, []);

  return { isTranslating, progress, translateChunks, abort };
}
