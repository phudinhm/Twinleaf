"use client";

import React, { useState } from "react";
import { X, Download, BookOpen, Languages, Sparkles, Loader2 } from "lucide-react";
import type { KindleExportMode } from "@/types";

interface ExportModalProps {
  initialTitle: string;
  initialAuthor: string;
  initialSourceLang: string;
  defaultMode: KindleExportMode;
  isExporting: boolean;
  onExport: (params: {
    title: string;
    author: string;
    sourceLang: string;
    exportMode: KindleExportMode;
  }) => void;
  onClose: () => void;
}

const EXPORT_MODES: Array<{
  id: KindleExportMode;
  title: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    id: "interlinear",
    title: "Song ngữ: Gốc trên · Dịch dưới",
    desc: "Đọc bản gốc và đối chiếu bản dịch ngay bên dưới. Nhấn giữ từ gốc trên Kindle để tra từ điển chính xác.",
    icon: <Languages className="w-4 h-4 text-emerald-600" />,
  },
  {
    id: "translated_first",
    title: "Song ngữ: Dịch trên · Gốc dưới",
    desc: "Đọc lướt mạch truyện tiếng Việt làm chính, giữ câu gốc bên dưới để tham khảo khi cần.",
    icon: <Sparkles className="w-4 h-4 text-amber-600" />,
  },
  {
    id: "translated_only",
    title: "Chỉ bản dịch (Chuẩn tiểu thuyết)",
    desc: "Thụt đầu dòng chuẩn sách xuất bản, căn đều 2 lề, tối ưu nhịp đọc liền mạch trên Kindle.",
    icon: <BookOpen className="w-4 h-4 text-sky-600" />,
  },
];

export default function ExportModal({
  initialTitle,
  initialAuthor,
  initialSourceLang,
  defaultMode,
  isExporting,
  onExport,
  onClose,
}: ExportModalProps) {
  const [title, setTitle] = useState(initialTitle || "Translated Book");
  const [author, setAuthor] = useState(initialAuthor || "Unknown Author");
  const [sourceLang, setSourceLang] = useState(initialSourceLang || "en");
  const [exportMode, setExportMode] = useState<KindleExportMode>(defaultMode);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-stone-200 p-6 space-y-5 animate-fade-in-scale"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-stone-800">
              Xuất EPUB chuẩn Kindle
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Tối ưu màn hình E-Ink, Dark Mode, mục lục chương thật &amp; tra từ điển Kindle
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-stone-100 text-stone-400 hover:text-stone-600 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Selector */}
        <div className="space-y-2">
          <label className="block text-[11px] font-bold text-stone-500 uppercase tracking-wider">
            Bố cục trang sách trên Kindle
          </label>
          <div className="space-y-2">
            {EXPORT_MODES.map((m) => {
              const selected = exportMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setExportMode(m.id)}
                  className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start gap-3 ${
                    selected
                      ? "border-emerald-500 bg-emerald-50/50 ring-1 ring-emerald-500/30"
                      : "border-stone-200 hover:border-stone-300 bg-white"
                  }`}
                >
                  <div className="mt-0.5 p-2 rounded-xl bg-white border border-stone-100 shadow-2xs">
                    {m.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-stone-800">
                      {m.title}
                    </div>
                    <p className="text-xs text-stone-500 mt-0.5 leading-relaxed">
                      {m.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Metadata for Kindle Library & Dictionary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-stone-500 uppercase tracking-wider mb-1">
              Tên sách
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-stone-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 text-stone-700"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-stone-500 uppercase tracking-wider mb-1">
              Ngôn ngữ gốc
            </label>
            <select
              value={sourceLang}
              onChange={(e) => setSourceLang(e.target.value)}
              className="w-full px-2.5 py-2 text-sm border border-stone-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 text-stone-700 bg-white"
              title="Giúp Kindle chọn đúng bộ từ điển khi nhấn giữ từ gốc"
            >
              <option value="en">English (en)</option>
              <option value="zh">中文 (zh)</option>
              <option value="ja">日本語 (ja)</option>
              <option value="ko">한국어 (ko)</option>
              <option value="fr">Français (fr)</option>
              <option value="de">Deutsch (de)</option>
              <option value="es">Español (es)</option>
              <option value="ru">Русский (ru)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-stone-500 uppercase tracking-wider mb-1">
            Tác giả
          </label>
          <input
            type="text"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-stone-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 text-stone-700"
          />
        </div>

        <div className="bg-stone-50 border border-stone-200/80 rounded-2xl p-3 text-[11px] text-stone-600 leading-relaxed">
          💡 <strong>Mẹo gửi lên Kindle:</strong> Kéo thả file <code>.epub</code> này vào{" "}
          <span className="font-semibold">amazon.com/sendtokindle</span> (hoặc gửi qua email{" "}
          <code>@kindle.com</code>) để có đầy đủ ảnh bìa, mục lục và đồng bộ vị trí đọc.
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 transition"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={() =>
              onExport({
                title: title.trim() || "Translated Book",
                author: author.trim() || "Unknown Author",
                sourceLang,
                exportMode,
              })
            }
            className="px-5 py-2.5 bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-60 rounded-xl text-xs font-semibold shadow-sm transition inline-flex items-center gap-2"
          >
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{isExporting ? "Đang tạo EPUB..." : "Tải file EPUB Kindle"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
