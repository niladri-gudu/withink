import fs from "node:fs";
import path from "node:path";

/**
 * Resolve the Next.js Server Action id for a named exported action from the
 * built client chunks. The id is a build artifact (stable for one `next build`)
 * and is used only to scope an E2E network block to ONE action — for example,
 * blocking the cloud push while still allowing the unlock and editor-load
 * actions to run.
 */
const cache = new Map<string, string>();

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (entry.name.endsWith(".js")) files.push(full);
  }
  return files;
}

export function findServerActionId(name: string): string {
  const cached = cache.get(name);
  if (cached) return cached;

  const chunksDir = path.resolve(process.cwd(), ".next", "static", "chunks");
  if (!fs.existsSync(chunksDir)) {
    throw new Error(
      `Cannot resolve server action "${name}": ${chunksDir} is missing. Run the production build first.`,
    );
  }

  // Next 16 action ids are hex hashes (currently 42 chars). Accept a range so
  // a future id-length change does not silently break the harness.
  const pattern = new RegExp(`"([0-9a-f]{32,})"[\\s\\S]{0,200}?"${name}"`);
  for (const file of walk(chunksDir)) {
    const match = pattern.exec(fs.readFileSync(file, "utf8"));
    const id = match?.[1];
    if (id) {
      cache.set(name, id);
      return id;
    }
  }
  throw new Error(`Server action id for "${name}" was not found in the build`);
}
