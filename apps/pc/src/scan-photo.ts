// 参考 walk-next 的 OpenCV 微信二维码解码；照片缩放后再检测，避免整张大图缩成小码。
export async function decodePhoto(
  file: File,
  fallback: (file: File) => Promise<string>,
): Promise<string> {
  const url = URL.createObjectURL(file),
    image = new Image();
  try {
    image.src = url;
    await image.decode();
    if (image.width * image.height > 60000000)
      throw Error("照片过大，请裁切个人签到码后重试");
    const { scan } = await import("qr-scanner-wechat");
    const variants: [number, number, number, number][] = [
      [0, 0, image.width, image.height],
      [
        image.width * 0.15,
        image.height * 0.15,
        image.width * 0.7,
        image.height * 0.7,
      ],
      [
        image.width * 0.3,
        image.height * 0.3,
        image.width * 0.4,
        image.height * 0.4,
      ],
    ];
    for (const [x, y, w, h] of variants) {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1800 / Math.max(w, h));
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("Canvas 2D 不可用");
      ctx.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
      try {
        const r = await scan(canvas);
        if (r.text) return r.text;
      } catch {}
    }
    return await fallback(file);
  } finally {
    URL.revokeObjectURL(url);
  }
}