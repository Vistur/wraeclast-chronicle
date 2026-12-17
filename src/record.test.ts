import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type Castle, parseSnapshot, record, snapshotPath } from "./record.ts";

const castle = (index: number, over: Partial<Castle> = {}): Castle => ({
  index,
  block_x: 0,
  block_y: 0,
  captured: "2026-12-14T12:00:00Z",
  faction: "Ezomyte",
  account: "顾锦#0001",
  relative_strength: 0.5,
  commanders: 10,
  adjacent_castle_indices: [],
  flags: {},
  ...over,
});

const body = (last_update: string, data: Castle[]) =>
  JSON.stringify({ data, meta: { last_update } });

test("records snapshots, captures, and skips repeated or older data", async () => {
  let response = "";
  let failures = 0;
  const server = createServer((_, res) => {
    if (failures-- > 0) res.statusCode = 503;
    res.end(response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const dir = await mkdtemp(join(tmpdir(), "castles-"));

  try {
    const first = body("2026-12-17T23:43:37Z", [castle(0), castle(1)]);
    response = first;
    failures = 1; // the first request fails, so this also covers the retry
    assert.match(await record(url, dir), /Saved 2 castles, 0 capture/);
    assert.match(await record(url, dir), /No new data/);

    const taken = { faction: "Karui", account: "b#2", captured: "2026-12-18T00:01:00Z" };
    response = body("2026-12-18T00:13:37Z", [
      castle(0, { commanders: 99 }), // reinforced, not captured
      castle(1, taken),
    ]);
    assert.match(await record(url, dir), /1 capture/);

    response = first; // stale CDN copy
    assert.match(await record(url, dir), /No new data/);

    const log = (await readFile(join(dir, "captures.jsonl"), "utf8")).trim().split("\n");
    assert.equal(log.length, 1);
    assert.deepEqual(JSON.parse(log[0]), {
      castle: 1,
      captured: taken.captured,
      from: { faction: "Ezomyte", account: "顾锦#0001", captured: "2026-12-14T12:00:00Z" },
      to: { faction: "Karui", account: "b#2" },
      seen_in: "2026-12-18T00:13:37Z",
    });

    const saved = join(dir, "snapshots", "2026-12-17", "23-43-37Z.json");
    assert.equal(await readFile(saved, "utf8"), first);
    assert.equal((await readdir(join(dir, "snapshots"))).length, 2);
  } finally {
    server.close();
    await rm(dir, { recursive: true });
  }
});

test("rejects malformed responses", () => {
  assert.throws(() => parseSnapshot("<html>"));
  assert.throws(() => parseSnapshot(body("2026-12-17T05:43:37Z", [])), /data/);
  assert.throws(() => parseSnapshot(body("../../etc", [castle(0)])), /last_update/);
});

test("snapshot paths use the UTC date", () => {
  assert.equal(
    snapshotPath("2026-12-17T00:30:00+01:00"),
    join("2026-12-16", "23-30-00Z.json"),
  );
});
