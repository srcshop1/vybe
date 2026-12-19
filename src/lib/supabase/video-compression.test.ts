import { describe, expect, it } from "vitest";
import { get720pDimensions } from "./video-compression";

describe("720p balanced video dimensions", () => {
  it("caps landscape videos at 1280 by 720 without distorting the frame", () => {
    expect(get720pDimensions(1920, 1080)).toEqual({ width: 1280, height: 720 });
  });

  it("keeps portrait videos vertical and within 720 by 1280", () => {
    expect(get720pDimensions(1080, 1920)).toEqual({ width: 720, height: 1280 });
  });

  it("does not upscale smaller sources and rounds dimensions to even pixels", () => {
    expect(get720pDimensions(640, 480)).toEqual({ width: 640, height: 480 });
    expect(get720pDimensions(853, 480)).toEqual({ width: 852, height: 480 });
  });

  it("rejects missing or invalid video dimensions", () => {
    expect(() => get720pDimensions(0, 1080)).toThrow("Video boyutları okunamadı.");
    expect(() => get720pDimensions(Number.NaN, 1080)).toThrow("Video boyutları okunamadı.");
  });
});
