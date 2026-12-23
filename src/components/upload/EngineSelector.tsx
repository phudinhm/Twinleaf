"use client";

import React from "react";

interface EngineSelectorProps {
  engine: string;
  onEngineChange: (engine: string) => void;
  targetLang: string;
  onTargetLangChange: (lang: string) => void;
}

export default function EngineSelector({
  engine,
  onEngineChange,
  targetLang,
  onTargetLangChange,
}: EngineSelectorProps) {
  return (
    <div className="bg-white/80 backdrop-blur-md p-5 rounded-3xl border border-stone-200/80 shadow-sm space-y-3.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {/* Free AI Engine Selection */}
        <div>
          <label className="block text-xs font-bold text-stone-500 uppercase tracking-wider mb-1.5">
            AI Dịch thuật (100% Free)
          </label>
          <select
            value={engine}
            onChange={(e) => onEngineChange(e.target.value)}
            className="w-full bg-white border border-stone-200 rounded-xl px-3.5 py-2.5 text-sm text-stone-700 shadow-sm focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 outline-none transition font-medium"
          >
            <optgroup label="🏆 Ưu tiên: Ngữ cảnh dài 1M & Dịch hay nhất">
              <option value="auto-free">✨ Tự động chọn Free tốt nhất (Auto Waterfall)</option>
              <option value="gemini-hydrogen">🧠 Gemini 4 Hydrogen — 1M context, văn học tự nhiên</option>
              <option value="nvidia-deepseek">📖 DeepSeek V4.1 Flash (NVIDIA) — 552B MoE, 1M context</option>
              <option value="openrouter-deepseek">🌐 DeepSeek V4.1 Flash (:free) — OpenRouter 1M context</option>
            </optgroup>
            <optgroup label="🌸 Văn phong mượt & Đa ngôn ngữ (1M – 256K)">
              <option value="openrouter-qwen">🌸 Qwen 3.6 Plus (:free) — Thơ mộng, 1M context</option>
              <option value="nvidia-qwen">🐉 Qwen 4 (35B MoE · NVIDIA) — 1M context</option>
              <option value="nvidia-glm">✨ GLM 5.3 Flash (NVIDIA) — 320B MoE, mượt tiếng Việt</option>
              <option value="gemini-helium">⚡ Gemini Helium — Cân bằng, nhanh, 1M context</option>
              <option value="gemma">💎 Gemma 4 31B — 256K context, 140+ ngôn ngữ</option>
            </optgroup>
            <optgroup label="🎯 Chuyên dịch & Siêu tốc">
              <option value="cohere-translate">🎯 Cohere North Small Translate — 218B chuyên dịch</option>
              <option value="groq-qwen">⚡ Groq Qwen 3.8 (27B) — Siêu tốc 450 tok/s</option>
              <option value="groq-gpt">🌟 Groq GPT-OSS 120B — 120B tham số siêu tốc</option>
              <option value="gemini-lite">🚀 Gemini 3.5 Flash-Lite — Hạn mức cao cho sách dày</option>
            </optgroup>
            <optgroup label="📋 Dự phòng không cần Key">
              <option value="google">🔤 Google Translate (Cơ bản)</option>
            </optgroup>
          </select>
        </div>

        {/* Language Selection */}
        <div>
          <label className="block text-xs font-bold text-stone-500 uppercase tracking-wider mb-1.5">
            Ngôn ngữ đích
          </label>
          <select
            value={targetLang}
            onChange={(e) => onTargetLangChange(e.target.value)}
            className="w-full bg-white border border-stone-200 rounded-xl px-3.5 py-2.5 text-sm text-stone-700 shadow-sm focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 outline-none transition font-medium"
          >
            <option value="vi">🇻🇳 Tiếng Việt</option>
            <option value="en">🇬🇧 English</option>
            <option value="es">🇪🇸 Español</option>
            <option value="fr">🇫🇷 Français</option>
            <option value="de">🇩🇪 Deutsch</option>
            <option value="ja">🇯🇵 日本語</option>
            <option value="zh-CN">🇨🇳 中文</option>
            <option value="ko">🇰🇷 한국어</option>
            <option value="th">🇹🇭 ภาษาไทย</option>
          </select>
        </div>
      </div>

      <p className="text-[11px] text-stone-500 leading-relaxed">
        Tự động giữ mạch truyện &amp; đại từ xưng hô qua từng đoạn; nếu 1 cổng free chạm giới hạn sẽ tự chuyển sang cổng free tiếp theo.
      </p>
    </div>
  );
}
