"use client";

import JSZip from "jszip";

const MAX_COVER_DATA_URL_LENGTH = 420_000;

export async function compressCoverDataUrl(
  dataUrl: string,
  maxDim = 1100,
  quality = 0.84
): Promise<string> {
  if (!dataUrl || dataUrl.length <= MAX_COVER_DATA_URL_LENGTH) {
    return dataUrl;
  }
  if (typeof window === "undefined") return dataUrl;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL("image/jpeg", quality);
        resolve(compressed.length < dataUrl.length ? compressed : dataUrl);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function extractCoverFromEpubFile(file: File): Promise<string | null> {
  try {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const container = zip.file("META-INF/container.xml");
    let opfPath = "";
    if (container) {
      const containerXml = await container.async("text");
      const match = containerXml.match(/full-path=["']([^"']+)["']/i);
      if (match) opfPath = match[1];
    }

    let coverHref: string | null = null;
    let opfDir = "";

    if (opfPath) {
      const parts = opfPath.split("/");
      parts.pop();
      opfDir = parts.join("/");
      if (opfDir) opfDir += "/";

      const opfFile = zip.file(opfPath);
      if (opfFile) {
        const opfXml = await opfFile.async("text");
        const ep3Match =
          opfXml.match(/<item[^>]+properties=["'][^"']*cover-image[^"']*["'][^>]+href=["']([^"']+)["']/i) ||
          opfXml.match(/<item[^>]+href=["']([^"']+)["'][^>]+properties=["'][^"']*cover-image[^"']*["']/i);

        if (ep3Match) {
          coverHref = ep3Match[1];
        } else {
          const ep2Match =
            opfXml.match(/<meta[^>]+name=["']cover["'][^>]+content=["']([^"']+)["']/i) ||
            opfXml.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']cover["']/i);
          if (ep2Match) {
            const coverId = ep2Match[1];
            const itemMatch =
              opfXml.match(new RegExp(`<item[^>]+id=["']${coverId}["'][^>]+href=["']([^"']+)["']`, "i")) ||
              opfXml.match(new RegExp(`<item[^>]+href=["']([^"']+)["'][^>]+id=["']${coverId}["']`, "i"));
            if (itemMatch) coverHref = itemMatch[1];
          }
        }
      }
    }

    let targetFile = coverHref
      ? zip.file((opfDir + decodeURIComponent(coverHref)).replace(/\/\.\//g, "/")) ||
        zip.file(decodeURIComponent(coverHref))
      : null;

    if (!targetFile) {
      for (const filename of Object.keys(zip.files)) {
        if (filename.match(/cover[s]?\.(jpg|jpeg|png|webp)$/i) && !zip.files[filename].dir) {
          targetFile = zip.file(filename);
          if (targetFile) break;
        }
      }
    }

    if (!targetFile) return null;

    const blob = await targetFile.async("blob");
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });

    return await compressCoverDataUrl(rawDataUrl);
  } catch {
    return null;
  }
}
