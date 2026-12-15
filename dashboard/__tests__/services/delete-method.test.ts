import assert from "node:assert/strict";
import { test } from "node:test";
import axios from "axios";
import { onDelete } from "../../app/services/_methods";

test("delete returns success for single, multiple and batch requests", async () => {
  const calls: Array<{ url: string | undefined; data: unknown }> = [];
  const client = axios.create({
    adapter: async (config) => {
      calls.push({ url: config.url, data: config.data });
      return { config, status: 200, statusText: "OK", data: {}, headers: {} };
    },
  });
  let refreshes = 0;
  const router = { refresh: () => { refreshes++; } };

  assert.equal(await onDelete(client, router, "one"), true);
  assert.equal(await onDelete(client, router, ["two", "three"]), true);
  assert.equal(await onDelete(client, router, ["four"], true), true);
  assert.deepEqual(calls.map((call) => call.url), ["one", "two", "three", "/batch"]);
  assert.deepEqual(JSON.parse(calls[3].data as string), { ids: ["four"] });
  assert.equal(refreshes, 3);
});

test("delete waits for all requests before refreshing after a partial failure", async () => {
  let finishSecond!: () => void;
  const second = new Promise<void>((resolve) => { finishSecond = resolve; });
  const client = axios.create({
    adapter: async (config) => {
      if (config.url === "first") throw new Error("Delete failed");
      await second;
      return { config, status: 200, statusText: "OK", data: {}, headers: {} };
    },
  });
  let refreshes = 0;
  const deleting = onDelete(client, { refresh: () => { refreshes++; } }, ["first", "second"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(refreshes, 0);
  finishSecond();
  await assert.rejects(deleting, /Delete failed/);
  assert.equal(refreshes, 1);
});
