import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";

test("band options reflect additions, edits and removals without a server restart", async (t) => {
  let items = [{ _id: "1", name: "Original" }];
  let fail = false;
  const server = createServer((_req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (fail) res.statusCode = 500;
    res.end(JSON.stringify({ items, total: items.length }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const previous = process.env.NEXT_PUBLIC_API_URI;
  process.env.NEXT_PUBLIC_API_URI = `http://127.0.0.1:${address.port}`;
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_API_URI;
    else process.env.NEXT_PUBLIC_API_URI = previous;
    server.close();
  });
  const { Bands } = await import("../app/services/bands");
  assert.deepEqual((await Bands.getOptions()).options, [{ id: "1", value: "Original" }]);
  items = [{ _id: "1", name: "Renamed" }, { _id: "2", name: "New band" }];
  assert.deepEqual((await Bands.getOptions()).options, [
    { id: "1", value: "Renamed" },
    { id: "2", value: "New band" },
  ]);
  items = [{ _id: "2", name: "New band" }];
  assert.deepEqual((await Bands.getOptions()).options, [{ id: "2", value: "New band" }]);
  fail = true;
  await assert.rejects(Bands.getOptions(), /No se han podido cargar las bandas/);
});
