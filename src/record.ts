import { appendFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_URL =
  "https://web.poecdn.com/api/endgame-castles/Conquerors%20of%20Wraeclast";

export interface Castle {
  index: number;
  block_x: number;
  block_y: number;
  captured: string;
  faction: string;
  account: string;
  relative_strength: number;
  commanders: number;
  adjacent_castle_indices: number[];
  flags: unknown;
}

export interface Snapshot {
  data: Castle[];
  meta: { last_update: string };
}

type Owner = Pick<Castle, "faction" | "account" | "captured">;

export interface Capture {
  castle: number;
  captured: string;
  from: Owner | null;
  to: { faction: string; account: string };
  seen_in: string;
}

/** Checks only what the recorder relies on, so new API fields don't break it. */
export function parseSnapshot(body: string): Snapshot {
  const json = JSON.parse(body);
  if (!Array.isArray(json?.data) || json.data.length === 0) {
    throw new Error("Unexpected response: `data` is missing or empty");
  }
  if (Number.isNaN(Date.parse(json?.meta?.last_update))) {
    throw new Error("Unexpected response: `meta.last_update` is not a date");
  }
  for (const c of json.data) {
    if (!Number.isInteger(c?.index) || typeof c.captured !== "string") {
      throw new Error(`Unexpected castle: ${JSON.stringify(c)}`);
    }
  }
  return json;
}

/** Castles whose owner or capture time changed between two snapshots. */
export function findCaptures(before: Snapshot, after: Snapshot): Capture[] {
  const previous = new Map(before.data.map((c) => [c.index, c]));
  return after.data
    .filter((c) => {
      const old = previous.get(c.index);
      return (
        !old ||
        old.captured !== c.captured ||
        old.account !== c.account ||
        old.faction !== c.faction
      );
    })
    .map((c) => {
      const old = previous.get(c.index);
      return {
        castle: c.index,
        captured: c.captured,
        from: old
          ? { faction: old.faction, account: old.account, captured: old.captured }
          : null,
        to: { faction: c.faction, account: c.account },
        seen_in: after.meta.last_update,
      };
    })
    .sort((a, b) => Date.parse(a.captured) - Date.parse(b.captured));
}

/** 2026-12-17T05:43:37Z -> 2026-12-17/05-43-37Z.json (sorts by time). */
export function snapshotPath(lastUpdate: string): string {
  const iso = new Date(lastUpdate).toISOString();
  return join(iso.slice(0, 10), `${iso.slice(11, 19).replaceAll(":", "-")}Z.json`);
}

async function newestSnapshot(dir: string): Promise<Snapshot | null> {
  await mkdir(dir, { recursive: true });
  const files = (await readdir(dir, { recursive: true }))
    .filter((f) => f.endsWith(".json"))
    .sort();
  const newest = files.at(-1);
  return newest ? parseSnapshot(await readFile(join(dir, newest), "utf8")) : null;
}

async function download(url: string, attempts = 3): Promise<string> {
  const repo = process.env.GITHUB_REPOSITORY;
  const contact = repo ? ` (+https://github.com/${repo})` : "";
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": `poe2-castle-recorder/1.0${contact}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (error) {
      if (attempt >= attempts) throw error;
      console.warn(`Attempt ${attempt} failed (${error}), retrying`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
    }
  }
}

export async function record(url: string, dataDir: string): Promise<string> {
  const body = await download(url);
  const current = parseSnapshot(body);
  const snapshots = join(dataDir, "snapshots");
  const previous = await newestSnapshot(snapshots);

  // A CDN can briefly serve an older copy, so ignore anything not newer.
  if (
    previous &&
    Date.parse(current.meta.last_update) <= Date.parse(previous.meta.last_update)
  ) {
    return `No new data (last update ${current.meta.last_update})`;
  }

  const captures = previous ? findCaptures(previous, current) : [];
  if (captures.length > 0) {
    const lines = captures.map((c) => JSON.stringify(c) + "\n").join("");
    await appendFile(join(dataDir, "captures.jsonl"), lines);
  }

  // Store the response untouched, so fields we don't know about yet survive.
  const file = join(snapshots, snapshotPath(current.meta.last_update));
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, body);

  return `Saved ${current.data.length} castles, ${captures.length} capture(s)`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(await record(process.env.CASTLES_URL || DEFAULT_URL, "data"));
}
