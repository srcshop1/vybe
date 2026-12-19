import { MAX_VIDEO_UPLOAD_BYTES, validateVideoFile } from "./video-constraints";

export const BALANCED_VIDEO_BITRATE_BPS = 1_700_000;
export const BALANCED_AUDIO_BITRATE_BPS = 128_000;
export const VIDEO_FRAME_RATE = 30;

export type VideoCompressionProgress = (percent: number) => void;

export function get720pDimensions(width: number, height: number): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("Video boyutları okunamadı.");
  }

  const isLandscape = width >= height;
  const maxWidth = isLandscape ? 1280 : 720;
  const maxHeight = isLandscape ? 720 : 1280;
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  const evenDimension = (value: number) => Math.max(2, Math.floor((value * scale) / 2) * 2);

  return {
    width: evenDimension(width),
    height: evenDimension(height),
  };
}

export async function compressVideoForUpload(
  file: File,
  onProgress: VideoCompressionProgress = () => undefined,
): Promise<File> {
  const fileError = validateVideoFile(file);
  if (fileError) throw new Error(fileError);
  if (typeof window === "undefined") throw new Error("Video sıkıştırma yalnızca tarayıcıda kullanılabilir.");

  const {
    BlobSource,
    BufferTarget,
    Conversion,
    Input,
    Mp4OutputFormat,
    Output,
    MP4,
    QTFF,
    WEBM,
  } = await import("mediabunny");

  const input = new Input({
    source: new BlobSource(file),
    formats: [MP4, QTFF, WEBM],
  });

  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) throw new Error("Video dosyasında görüntü akışı bulunamadı.");

    const [sourceWidth, sourceHeight] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
    ]);
    const dimensions = get720pDimensions(sourceWidth, sourceHeight);
    const target = new BufferTarget();
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: false }),
      target,
    });
    const pixelsAt720p = 1280 * 720;
    const pixelRatio = (dimensions.width * dimensions.height) / pixelsAt720p;
    const videoBitrate = Math.round(Math.min(
      BALANCED_VIDEO_BITRATE_BPS,
      Math.max(450_000, BALANCED_VIDEO_BITRATE_BPS * pixelRatio),
    ));

    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      copy: false,
      video: {
        width: dimensions.width,
        height: dimensions.height,
        codec: "avc",
        bitrate: videoBitrate,
        frameRate: VIDEO_FRAME_RATE,
        forceTranscode: true,
      },
      audio: {
        codec: "aac",
        bitrate: BALANCED_AUDIO_BITRATE_BPS,
        forceTranscode: true,
      },
      showWarnings: false,
    });

    if (!conversion.isValid) {
      throw new Error("Tarayıcı bu videonun biçimini dönüştüremedi. Güncel Chrome, Edge veya Safari ile yeniden dene.");
    }

    conversion.onProgress = (progress) => {
      onProgress(Math.max(0, Math.min(99, Math.round(progress * 100))));
    };
    await conversion.execute();

    const buffer = target.buffer;
    if (!buffer) throw new Error("Dönüştürülmüş video oluşturulamadı.");

    const baseName = file.name.replace(/\.[^.]+$/, "") || "vybe-video";
    const compressedFile = new File([buffer], `${baseName}-720p.mp4`, {
      type: "video/mp4",
      lastModified: Date.now(),
    });
    if (compressedFile.size > MAX_VIDEO_UPLOAD_BYTES) {
      throw new Error("720p çıktı 50 MB sınırını aşıyor. Daha kısa bir video seçip yeniden dene.");
    }

    onProgress(100);
    return compressedFile;
  } catch (compressionError) {
    if (compressionError instanceof Error) throw compressionError;
    throw new Error("Video 720p olarak sıkıştırılamadı. Güncel bir tarayıcıyla yeniden dene.");
  } finally {
    input.dispose();
  }
}
