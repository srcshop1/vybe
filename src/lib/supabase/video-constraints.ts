export const MAX_VIDEO_UPLOAD_BYTES = 50 * 1024 * 1024;

const VIDEO_EXTENSIONS: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

export function validateVideoFile(file: Pick<File, "type" | "size">): string | null {
  if (!(file.type in VIDEO_EXTENSIONS)) return "MP4, WebM veya MOV video seç.";
  if (file.size <= 0) return "Video dosyası boş görünüyor.";
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) return "Video en fazla 50 MB olabilir.";
  return null;
}

export function getVideoExtension(mimeType: string): string | null {
  return VIDEO_EXTENSIONS[mimeType] ?? null;
}
