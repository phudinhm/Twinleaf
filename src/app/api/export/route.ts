import { NextRequest, NextResponse } from "next/server";
import epub from "epub-gen-memory";
import { marked } from "marked";
import JSZip from "jszip";
import type { KindleExportMode } from "@/types";

export const maxDuration = 60;

interface Chunk {
  id?: number;
  original: string;
  translated?: string;
  isHeading?: boolean;
}

const CHAPTER_PATTERN =
  /^(?:#{1,6}\s+|(?:chapter|chương|hồi|phần|part|book|quyển|tập|act|scene|section)\s+(?:[0-9]+|[ivxlcdm]+|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|one|two|three|four|five|six|seven|eight|nine|ten)\b|(?:prologue|epilogue|preface|foreword|introduction|afterword|acknowledgments|lời mở đầu|lời nói đầu|mở đầu|kết thúc|ngoại truyện|vĩ thanh|chương mở đầu)\b|第[0-9一二三四五六七八九十百千]+[章回節节篇卷])/i;

const SCENE_BREAK_PATTERN = /^(?:\*\s*\*\s*\*|-\s*-\s*-|_\s*_\s_|~{3,}|\*{3,}|-{3,}|_{3,}|•\s*•\s*•)$/;

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function normalizeBcp47(lang: string | undefined, fallback = "en"): string {
  if (!lang) return fallback;
  const trimmed = lang.trim();
  if (!trimmed) return fallback;
  if (trimmed.toLowerCase() === "zh-cn") return "zh-Hans";
  if (trimmed.toLowerCase() === "zh-tw") return "zh-Hant";
  return trimmed.split(/[_]/)[0];
}

function cleanXmlArtifacts(text: string): string {
  if (!text) return "";
  let s = text
    .replace(/<\?xml[^>]*\?>/gi, "")
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<package[\s\S]*?<\/package>/gi, "")
    .replace(/<metadata[\s\S]*?<\/metadata>/gi, "")
    .replace(/<manifest[\s\S]*?<\/manifest>/gi, "")
    .replace(/<spine[\s\S]*?<\/spine>/gi, "")
    .replace(/<guide[\s\S]*?<\/guide>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\s*(xmlns(:[a-z0-9]+)?|xml:lang|epub:type)=["'][^"']*["']/gi, "")
    .replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, "$1")
    .replace(/<br\s*\/?>/gi, " · ")
    .replace(/<\/?(html|head|body|div|span|section|article|nav|header|footer|aside)[^>]*>/gi, "")
    // Strip broken internal EPUB markdown anchors like [Chapter 1](#anchor) -> Chapter 1
    .replace(/\[([^\]]+)\]\(#[^)]*\)/g, "$1");

  // Clean markdown tables into readable prose lines
  if (s.includes("|") && /\|[\s:-]+\|/.test(s)) {
    s = s
      .split("\n")
      .filter((line) => !/^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/.test(line))
      .map((line) =>
        line
          .replace(/^\s*\|\s*/, "")
          .replace(/\s*\|\s*$/, "")
          .split(/\s*\|\s*/)
          .filter(Boolean)
          .join(" — ")
      )
      .filter(Boolean)
      .join(" | ");
  }

  return s
    .replace(
      /([.!?\u2026:;])([A-Z\u00C0-\u024F\u1EA0-\u1EF9\u201C\u0022\u0027\u2018])/gu,
      "$1 $2"
    )
    .replace(/([\p{L}\d][.!?\u2026])([\p{L}])/gu, "$1 $2")
    .replace(/ {2,}/g, " ")
    .trim();
}

function renderInlineXhtml(text: string): string {
  const safe = text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return marked.parseInline(safe) as string;
}

function stripMarkdownForToc(text: string): string {
  return text
    .replace(/^#+\s*/, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isHeadingChunk(item: Chunk, orig: string): boolean {
  if (item.isHeading || orig.startsWith("#")) return true;
  const plain = orig.trim();
  if (plain.length > 0 && plain.length <= 100 && !/[.!?。！？]$/.test(plain)) {
    if (CHAPTER_PATTERN.test(plain)) return true;
  }
  return false;
}

function isSceneBreak(orig: string, trans: string): boolean {
  const s = orig.trim();
  if (SCENE_BREAK_PATTERN.test(s)) return true;
  if (!s && SCENE_BREAK_PATTERN.test(trans.trim())) return true;
  return false;
}

function buildKindleCss(exportMode: KindleExportMode): string {
  // Note: Do NOT hardcode body margins or dark body text colors,
  // so Kindle's built-in Margin slider, Font picker, and Dark Mode work natively.
  const baseCss = `
    body {
      margin: 0;
      padding: 0;
      line-height: 1.55;
      font-family: "Bookerly", "Literata", Georgia, serif;
    }

    /* Title Page */
    .title-page {
      text-align: center;
      padding: 15% 6% 10% 6%;
    }
    .book-title {
      font-size: 1.9em;
      font-weight: bold;
      line-height: 1.25;
      margin: 0 0 0.5em 0;
    }
    .book-author {
      font-size: 1.1em;
      font-style: italic;
      margin: 0 0 2em 0;
    }
    .book-divider {
      width: 35%;
      margin: 1.5em auto;
      border: none;
      border-top: 1px solid #888888;
    }
    .book-badge {
      font-size: 0.85em;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      margin-top: 1.5em;
    }
    .book-note {
      font-size: 0.82em;
      font-style: italic;
      margin-top: 0.6em;
    }

    /* Chapter Headers — keep heading glued to first paragraph on Kindle */
    .chapter-header {
      text-align: center;
      margin: 1.4em 0 1.4em 0;
      padding-bottom: 0.7em;
      border-bottom: 1px solid #999999;
      page-break-after: avoid;
      break-after: avoid;
    }
    h1.chapter-title {
      font-size: 1.45em;
      font-weight: bold;
      line-height: 1.3;
      margin: 0;
      page-break-after: avoid;
      break-after: avoid;
    }
    .chapter-subtitle {
      font-size: 0.92em;
      font-style: italic;
      margin: 0.45em 0 0 0;
      page-break-after: avoid;
      break-after: avoid;
    }

    /* Scene Break */
    p.scene-break {
      text-align: center;
      text-indent: 0;
      letter-spacing: 0.4em;
      margin: 1.35em 0;
      font-weight: normal;
      page-break-after: avoid;
      break-after: avoid;
    }

    /* Table of Contents */
    h1.h1 {
      text-align: center;
      font-size: 1.5em;
      margin: 1em 0 1.2em 0;
    }
    li.table-of-content {
      margin-bottom: 0.55em;
      line-height: 1.4;
    }
    li.table-of-content a {
      text-decoration: none;
    }
  `;

  if (exportMode === "translated_only") {
    return (
      baseCss +
      `
      p.novel-para {
        margin: 0 0 0.25em 0;
        text-indent: 1.5em;
        text-align: justify;
        line-height: 1.58;
        orphans: 2;
        widows: 2;
      }
      p.novel-para.first-para {
        text-indent: 0;
      }
    `
    );
  }

  // Bilingual CSS (interlinear or translated_first)
  // Avoid page-break-inside: avoid on pairs so Kindle doesn't create half-empty pages.
  return (
    baseCss +
    `
    .bilingual-pair {
      margin: 0 0 1.05em 0;
      orphans: 2;
      widows: 2;
    }
    p.primary-text {
      font-size: 1em;
      line-height: 1.58;
      text-align: left;
      text-indent: 0;
      margin: 0 0 0.32em 0;
      orphans: 2;
      widows: 2;
    }
    p.secondary-text {
      font-size: 0.93em;
      font-style: italic;
      line-height: 1.5;
      text-align: left;
      text-indent: 0;
      margin: 0;
      padding-left: 0.7em;
      border-left: 2px solid #888888;
      orphans: 2;
      widows: 2;
    }
  `
  );
}

async function enhanceEpubForKindle(
  rawBuffer: Buffer,
  opts: {
    hasCover: boolean;
    coverExt: string;
    coverMime: string;
    bookLang: string;
    firstChapterHref: string | null;
  }
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(rawBuffer);
  const opfFile = zip.file("OEBPS/content.opf");
  if (!opfFile) return rawBuffer;

  let opf = await opfFile.async("text");

  // 1. Remove Apple iBooks-only meta that can trigger warnings on Kindle conversion
  opf = opf.replace(/<meta[^>]+property=["']ibooks:specified-fonts["'][^>]*>[^<]*<\/meta>\s*/gi, "");

  // 2. Add EPUB 3 properties="cover-image" on image_cover for crisp Kindle thumbnails
  if (opts.hasCover) {
    opf = opf.replace(
      /<item\s+id=["']image_cover["']([^>]*)\/>/i,
      (full, rest) =>
        rest.includes("properties=")
          ? full
          : `<item id="image_cover"${rest} properties="cover-image" />`
    );

    // 3. Inject dedicated full-bleed cover.xhtml as first spine item
    const coverXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${opts.bookLang}" lang="${opts.bookLang}">
<head>
  <meta charset="UTF-8" />
  <title>Cover</title>
  <style type="text/css">
    html, body { margin: 0; padding: 0; text-align: center; }
    .cover-wrap { text-align: center; margin: 0; padding: 0; }
    img { max-width: 100%; max-height: 100%; width: auto; height: auto; }
  </style>
</head>
<body epub:type="cover">
  <div class="cover-wrap">
    <img src="cover.${opts.coverExt}" alt="Cover" />
  </div>
</body>
</html>`;

    zip.file("OEBPS/cover.xhtml", coverXhtml);

    opf = opf.replace(
      /<manifest>/i,
      `<manifest>\n        <item id="cover_page" href="cover.xhtml" media-type="application/xhtml+xml" />`
    );
    opf = opf.replace(
      /<spine([^>]*)>/i,
      `<spine$1>\n        <itemref idref="cover_page" />`
    );
  }

  // 4. Improve <guide> landmarks so Kindle "Cover", "Table of Contents", and "Beginning" work natively
  const guideRefs: string[] = [];
  if (opts.hasCover) {
    guideRefs.push(`<reference type="cover" title="Cover" href="cover.xhtml"/>`);
  }
  guideRefs.push(`<reference type="toc" title="Table of Contents" href="toc.xhtml"/>`);
  if (opts.firstChapterHref) {
    guideRefs.push(`<reference type="text" title="Start" href="${opts.firstChapterHref}"/>`);
  }

  opf = opf.replace(
    /<guide>[\s\S]*?<\/guide>/i,
    `<guide>\n        ${guideRefs.join("\n        ")}\n    </guide>`
  );

  zip.file("OEBPS/content.opf", opf);

  return await zip.generateAsync({
    type: "nodebuffer",
    mimeType: "application/epub+zip",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });
}

export async function POST(req: NextRequest) {
  try {
    const {
      title,
      author: bookAuthor,
      cover,
      chunks,
      markdown,
      targetLang,
      sourceLang,
      exportMode = "interlinear",
    }: {
      title?: string;
      author?: string;
      cover?: string | null;
      chunks?: Chunk[];
      markdown?: string;
      targetLang?: string;
      sourceLang?: string;
      exportMode?: KindleExportMode;
    } = await req.json();

    const bookTitle = (title || "Translated Book").trim();
    const bookLang = normalizeBcp47(targetLang, "vi");
    const srcLang = normalizeBcp47(sourceLang, "en");
    const authorName = (bookAuthor || "Twinleaf Translator").trim();
    const mode: KindleExportMode =
      exportMode === "translated_only" || exportMode === "translated_first"
        ? exportMode
        : "interlinear";
    const isVi = bookLang.startsWith("vi");

    // Prepare cover image if provided
    let coverFile: File | undefined = undefined;
    let coverExt = "jpeg";
    let coverMime = "image/jpeg";
    if (cover && typeof cover === "string" && cover.startsWith("data:image/")) {
      try {
        const [header, b64] = cover.split(",");
        const mimeMatch = header.match(/data:([^;]+)/);
        const rawMime = (mimeMatch ? mimeMatch[1] : "image/jpeg").toLowerCase();
        if (rawMime.includes("png")) {
          coverMime = "image/png";
          coverExt = "png";
        } else if (rawMime.includes("webp")) {
          coverMime = "image/webp";
          coverExt = "webp";
        } else {
          coverMime = "image/jpeg";
          coverExt = "jpeg";
        }
        if (b64) {
          const imgBuffer = Buffer.from(b64, "base64");
          if (imgBuffer.length > 0) {
            coverFile = new File([imgBuffer], `cover.${coverExt}`, { type: coverMime });
          }
        }
      } catch (e) {
        console.warn("Could not process cover for export:", e);
      }
    }

    const kindleCss = buildKindleCss(mode);

    interface BuiltChapter {
      title: string;
      content: string;
      excludeFromToc?: boolean;
      beforeToc?: boolean;
      filename?: string;
    }

    const chapters: BuiltChapter[] = [];

    // Add clean frontmatter Title Page (before TOC)
    const modeBadge =
      mode === "translated_only"
        ? isVi
          ? "Bản dịch Tiếng Việt · Tối ưu cho Kindle"
          : "Translated Edition · Kindle Optimized"
        : isVi
        ? "Ấn bản Song ngữ · Tối ưu cho Kindle"
        : "Bilingual Edition · Kindle Optimized";

    chapters.push({
      title: bookTitle,
      excludeFromToc: true,
      beforeToc: true,
      filename: "titlepage.xhtml",
      content: `
        <div class="title-page">
          <h1 class="book-title">${escapeXml(bookTitle)}</h1>
          <p class="book-author">${escapeXml(authorName)}</p>
          <hr class="book-divider" />
          <p class="book-badge">${escapeXml(modeBadge)}</p>
          <p class="book-note">Compiled by Twinleaf</p>
        </div>
      `,
    });

    if (Array.isArray(chunks) && chunks.length > 0) {
      const cleanedItems = chunks
        .map((c) => ({
          raw: c,
          orig: cleanXmlArtifacts(c.original || ""),
          trans: cleanXmlArtifacts(c.translated || ""),
        }))
        .filter(({ orig, trans }) => {
          if (!orig && !trans) return false;
          if (orig.startsWith("<?xml") || orig.startsWith("<package") || orig.startsWith("<!DOCTYPE")) {
            return false;
          }
          return true;
        });

      const hasExplicitHeadings = cleanedItems.some(({ raw, orig }) => isHeadingChunk(raw, orig));
      const FALLBACK_CHAPTER_SIZE = 80;

      let currentTitle = isVi ? "Mở đầu" : "Opening";
      let currentHtml = "";
      let paraCountInChapter = 0;
      let isFirstParaAfterBreak = true;
      let autoPartIndex = 1;

      const flushChapter = () => {
        if (!currentHtml.trim()) return;
        chapters.push({
          title: currentTitle,
          content: currentHtml,
        });
        currentHtml = "";
        paraCountInChapter = 0;
      };

      const renderChapterHeader = (origHeading: string, transHeading: string) => {
        const cleanOrig = stripMarkdownForToc(origHeading);
        const cleanTrans = stripMarkdownForToc(transHeading);
        const origHtml = renderInlineXhtml(origHeading.replace(/^#+\s*/, ""));
        const transHtml = transHeading ? renderInlineXhtml(transHeading.replace(/^#+\s*/, "")) : "";

        if (mode === "translated_only") {
          const displayTitle = cleanTrans || cleanOrig || (isVi ? `Chương ${chapters.length}` : `Chapter ${chapters.length}`);
          currentTitle = displayTitle.slice(0, 90);
          return `<div class="chapter-header"><h1 class="chapter-title" lang="${transHtml ? bookLang : srcLang}" xml:lang="${transHtml ? bookLang : srcLang}">${transHtml || origHtml}</h1></div>`;
        }

        if (mode === "translated_first") {
          currentTitle = (cleanTrans || cleanOrig).slice(0, 90);
          return `
            <div class="chapter-header">
              <h1 class="chapter-title" lang="${transHtml ? bookLang : srcLang}" xml:lang="${transHtml ? bookLang : srcLang}">${transHtml || origHtml}</h1>
              ${transHtml && cleanOrig && cleanOrig !== cleanTrans ? `<p class="chapter-subtitle" lang="${srcLang}" xml:lang="${srcLang}">${origHtml}</p>` : ""}
            </div>
          `;
        }

        // interlinear: original primary heading + translated subtitle
        currentTitle =
          cleanTrans && cleanOrig && cleanOrig !== cleanTrans
            ? `${cleanTrans} (${cleanOrig})`.slice(0, 90)
            : (cleanTrans || cleanOrig).slice(0, 90);

        return `
          <div class="chapter-header">
            <h1 class="chapter-title" lang="${srcLang}" xml:lang="${srcLang}">${origHtml}</h1>
            ${transHtml && cleanOrig !== cleanTrans ? `<p class="chapter-subtitle" lang="${bookLang}" xml:lang="${bookLang}">${transHtml}</p>` : ""}
          </div>
        `;
      };

      for (let i = 0; i < cleanedItems.length; i++) {
        const { raw, orig, trans } = cleanedItems[i];

        // Scene break (*** / ---)
        if (isSceneBreak(orig, trans)) {
          currentHtml += `<p class="scene-break">* * *</p>`;
          isFirstParaAfterBreak = true;
          continue;
        }

        // Chapter heading
        if (isHeadingChunk(raw, orig)) {
          flushChapter();
          currentHtml += renderChapterHeader(orig, trans);
          isFirstParaAfterBreak = true;
          continue;
        }

        const origParsed = orig ? renderInlineXhtml(orig) : "";
        const transParsed = trans ? renderInlineXhtml(trans) : "";

        if (mode === "translated_only") {
          const textHtml = transParsed || origParsed;
          const paraLang = transParsed ? bookLang : srcLang;
          if (textHtml) {
            currentHtml += `<p class="novel-para${isFirstParaAfterBreak ? " first-para" : ""}" lang="${paraLang}" xml:lang="${paraLang}">${textHtml}</p>`;
            isFirstParaAfterBreak = false;
            paraCountInChapter++;
          }
        } else if (mode === "translated_first") {
          if (transParsed && origParsed) {
            currentHtml += `
              <div class="bilingual-pair">
                <p class="primary-text" lang="${bookLang}" xml:lang="${bookLang}">${transParsed}</p>
                <p class="secondary-text" lang="${srcLang}" xml:lang="${srcLang}">${origParsed}</p>
              </div>
            `;
          } else if (origParsed || transParsed) {
            const pHtml = transParsed || origParsed;
            const pLang = transParsed ? bookLang : srcLang;
            currentHtml += `<div class="bilingual-pair"><p class="primary-text" lang="${pLang}" xml:lang="${pLang}">${pHtml}</p></div>`;
          }
          paraCountInChapter++;
        } else {
          // interlinear: original on top, translation below
          if (origParsed && transParsed) {
            currentHtml += `
              <div class="bilingual-pair">
                <p class="primary-text" lang="${srcLang}" xml:lang="${srcLang}">${origParsed}</p>
                <p class="secondary-text" lang="${bookLang}" xml:lang="${bookLang}">${transParsed}</p>
              </div>
            `;
          } else if (origParsed || transParsed) {
            const pHtml = origParsed || transParsed;
            const pLang = origParsed ? srcLang : bookLang;
            currentHtml += `<div class="bilingual-pair"><p class="primary-text" lang="${pLang}" xml:lang="${pLang}">${pHtml}</p></div>`;
          }
          paraCountInChapter++;
        }

        // Only split automatically if the book has NO explicit headings at all
        if (!hasExplicitHeadings && paraCountInChapter >= FALLBACK_CHAPTER_SIZE) {
          currentTitle = isVi ? `Phần ${autoPartIndex}` : `Part ${autoPartIndex}`;
          const headerHtml = `<div class="chapter-header"><h1 class="chapter-title">${escapeXml(currentTitle)}</h1></div>`;
          currentHtml = headerHtml + currentHtml;
          flushChapter();
          autoPartIndex++;
          isFirstParaAfterBreak = true;
        }
      }

      if (currentHtml.trim()) {
        if (!hasExplicitHeadings) {
          currentTitle = isVi ? `Phần ${autoPartIndex}` : `Part ${autoPartIndex}`;
          currentHtml =
            `<div class="chapter-header"><h1 class="chapter-title">${escapeXml(currentTitle)}</h1></div>` +
            currentHtml;
        } else if (chapters.length === 1 && !currentHtml.includes('class="chapter-header"')) {
          currentHtml =
            `<div class="chapter-header"><h1 class="chapter-title">${escapeXml(currentTitle)}</h1></div>` +
            currentHtml;
        }
        flushChapter();
      }
    } else if (markdown) {
      const cleanMd = cleanXmlArtifacts(markdown);
      chapters.push({
        title: bookTitle,
        content: marked.parse(cleanMd) as string,
      });
    }

    if (chapters.length === 1) {
      // Only titlepage existed
      chapters.push({
        title: bookTitle,
        content: "<p>No content translated.</p>",
      });
    }

    // Identify first real chapter filename (after titlepage) for Kindle "Beginning" landmark
    const firstContentChapter = chapters.find((c) => !c.beforeToc);
    const firstChapterIndex = firstContentChapter ? chapters.indexOf(firstContentChapter) : -1;
    const firstChapterHref =
      firstChapterIndex >= 0
        ? firstContentChapter?.filename || `${firstChapterIndex}_${firstContentChapter?.title ? "" : ""}`
        : null;

    const options: Record<string, unknown> = {
      title: bookTitle,
      author: authorName,
      publisher: "Twinleaf",
      lang: mode === "translated_only" ? bookLang : srcLang,
      css: kindleCss,
      version: 3,
      prependChapterTitles: false,
      numberChaptersInTOC: false,
      tocTitle: isVi ? "Mục lục" : "Table of Contents",
    };

    if (coverFile) {
      options.cover = coverFile;
    }

    const rawEpubBuffer = await epub(
      options as unknown as Parameters<typeof epub>[0],
      chapters
    );

    // Inspect generated spine to resolve exact filename of the first content chapter
    const tempZip = await JSZip.loadAsync(rawEpubBuffer);
    const opfText = (await tempZip.file("OEBPS/content.opf")?.async("text")) || "";
    const afterTocMatch = opfText.match(
      /<itemref\s+idref=["']toc["']\s*\/>\s*<itemref\s+idref=["']([^"']+)["']/i
    );
    let resolvedFirstHref: string | null = firstChapterHref ? null : null;
    if (afterTocMatch) {
      const firstId = afterTocMatch[1];
      const hrefMatch = opfText.match(
        new RegExp(`<item[^>]+id=["']${firstId}["'][^>]+href=["']([^"']+)["']`, "i")
      );
      if (hrefMatch) resolvedFirstHref = hrefMatch[1];
    }

    const enhancedBuffer = await enhanceEpubForKindle(rawEpubBuffer, {
      hasCover: Boolean(coverFile),
      coverExt,
      coverMime,
      bookLang: mode === "translated_only" ? bookLang : srcLang,
      firstChapterHref: resolvedFirstHref,
    });

    const safeFileTitle = bookTitle.replace(/[\\/:*?"<>|]/g, "_");
    const modeSuffix = mode === "translated_only" ? `-${bookLang}` : `-${bookLang}-bilingual`;

    return new NextResponse(enhancedBuffer as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/epub+zip",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(
          `${safeFileTitle}${modeSuffix}.epub`
        )}"`,
      },
    });
  } catch (error: unknown) {
    console.error("Export error:", error);
    const message = error instanceof Error ? error.message : "Failed to generate EPUB";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
