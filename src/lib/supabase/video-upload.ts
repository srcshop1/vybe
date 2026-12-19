import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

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

export async function uploadVideoWithProgress(
  file: File,
  objectPath: string,
  onProgress: (percent: number) => void,
): Promise<void> {
  const fileError = validateVideoFile(file);
  if (fileError) throw new Error(fileError);

  const config = getSupabasePublicConfig();
  const supabase = getSupabaseBrowserClient();
  if (!config || !supabase) throw new Error("Supabase bağlantı ayarları bulunamadı.");

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session?.access_token) throw new Error("Video yüklemek için giriş yap.");

  const encodedPath = objectPath.split("/").map(encodeURIComponent).join("/");
  const endpoint = `${config.url.replace(/\/$/, "")}/storage/v1/object/vybe-videos/${encodedPath}`;

  await new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", endpoint);
    request.timeout = 180_000;
    request.setRequestHeader("apikey", config.publishableKey);
    request.setRequestHeader("Authorization", `Bearer ${sessionData.session!.access_token}`);
    request.setRequestHeader("Content-Type", file.type);
    request.setRequestHeader("x-upsert", "false");

    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(100);
        resolve();
        return;
      }
      let message = "Video yüklenemedi.";
      try {
        const response = JSON.parse(request.responseText) as { message?: string; error?: string; error_description?: string };
        message = response.message ?? response.error_description ?? response.error ?? message;
      } catch {
        // Keep the safe generic message if Storage returns non-JSON output.
      }
      reject(new Error(message));
    };
    request.onerror = () => reject(new Error("Ağ bağlantısı kesildi. Yeniden deneyebilirsin."));
    request.ontimeout = () => reject(new Error("Yükleme zaman aşımına uğradı. Daha küçük bir video deneyebilirsin."));
    request.onabort = () => reject(new Error("Yükleme iptal edildi."));
    request.send(file);
  });
}
