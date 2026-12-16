import fs from "node:fs";

export function tailFile(file: string, maxLines = 200): string[] {
  try {
    const text = fs.readFileSync(file, "utf8");
    return text.split(/\r?\n/).filter((line) => line.length > 0).slice(-maxLines);
  } catch {
    return [];
  }
}
