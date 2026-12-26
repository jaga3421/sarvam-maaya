import { LIMITS } from "@/domain/limits";

const LONGEST_SIDE = 2200;
const QUALITY = 0.85;

export type Prepared = { page: Blob } | { problem: "unopened" | "tooBig" };

/** The new size, never larger than the old one. */
export function fit(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const asText = (file: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error ?? new Error("The file cannot be read"));
  reader.readAsDataURL(file);
});

/** The picture, turned the way it was taken. Throws when this browser cannot open it, such as HEIC outside Safari. */
async function decode(file: Blob): Promise<{ picture: ImageBitmap | HTMLImageElement; width: number; height: number; free: () => void }> {
  try {
    const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { picture, width: picture.width, height: picture.height, free: () => picture.close() };
  } catch {
    // Some versions of Safari open more kinds of pictures here than above.
    // As text, because Chrome asks for a broken picture at a blob: address once more, in a way that our policy refuses.
    const picture = new Image();
    picture.src = await asText(file);
    await picture.decode();
    return { picture, width: picture.naturalWidth, height: picture.naturalHeight, free: () => picture.removeAttribute("src") };
  }
}

/** Draws the picture again as a small JPEG. That also leaves behind the place, the time and the phone in the file. */
async function redraw(file: Blob): Promise<Blob | null> {
  const { picture, width, height, free } = await decode(file);
  const canvas = document.createElement("canvas");
  try {
    Object.assign(canvas, fit(width, height));
    const pen = canvas.getContext("2d");
    if (!pen || !width || !height) return null;
    pen.fillStyle = "#fff";   // a see-through picture would turn black
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  } finally {
    free();
    canvas.width = canvas.height = 0;   // iPhones give the memory back only then
  }
}

/** Makes the chosen file ready to send. A PDF stays as it is. */
export async function prepare(file: Blob): Promise<Prepared> {
  try {
    const start = await file.slice(0, 5).text();
    const page = start === "%PDF-" ? new Blob([file], { type: "application/pdf" }) : await redraw(file);
    if (page?.type !== "application/pdf" && page?.type !== "image/jpeg") return { problem: "unopened" };
    return page.size > LIMITS.uploadBytes ? { problem: "tooBig" } : { page };
  } catch {
    return { problem: "unopened" };
  }
}
