import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findBotRefreshToken, readConfiguration, saveRefreshToken } from "../scripts/import-gmail-token.mjs";

const envText = "OTHER=preserved\nGMAIL_OAUTH_CLIENT_ID=client-id\nGMAIL_OAUTH_CLIENT_SECRET=client-secret\nGMAIL_OAUTH_REFRESH_TOKEN=\n";

async function temporaryFiles(run: (path: string, credentialsPath: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), "gmail-import-test-"));
  const path = join(directory, ".env.local");
  const credentialsPath = join(directory, "credentials.json");
  try {
    await writeFile(path, envText, { mode: 0o600 });
    await writeFile(credentialsPath, JSON.stringify({ web: { client_id: "client-id", client_secret: "client-secret" } }), { mode: 0o600 });
    await run(path, credentialsPath);
  } finally {
    await rm(directory, { recursive: true });
  }
}

test("imports only the bot's latest Google refresh token", async () => {
  const collection = {
    async findOne(query: object, options: { projection: object; sort: object }) {
      assert.deepEqual(query, { service: "google" });
      assert.deepEqual(options.sort, { $natural: -1 });
      assert.deepEqual(options.projection, { _id: 0, "tokens.refresh_token": 1 });
      return { tokens: { refresh_token: "1//test-token" } };
    },
  };
  assert.equal(await findBotRefreshToken(collection), "1//test-token");
  await assert.rejects(findBotRefreshToken({ findOne: async () => null }), /no tiene un refresh token/);
  await assert.rejects(findBotRefreshToken({ findOne: async () => ({ tokens: { refresh_token: "bad\nvalue" } }) }), /no es compatible/);
});

test("refuses mismatched credentials, existing tokens, duplicate keys and concurrent changes", async () => {
  await temporaryFiles(async (path, credentialsPath) => {
    const config = await readConfiguration(path, credentialsPath);
    await saveRefreshToken(config, "1//test-token");
    assert.equal(await readFile(path, "utf8"), envText.replace("GMAIL_OAUTH_REFRESH_TOKEN=", "GMAIL_OAUTH_REFRESH_TOKEN=1//test-token"));
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    await assert.rejects(readConfiguration(path, credentialsPath), /no se sustituirá/);
  });
  await temporaryFiles(async (path, credentialsPath) => {
    const config = await readConfiguration(path, credentialsPath);
    await writeFile(path, `${envText}EXTERNAL_CHANGE=preserved\n`);
    await assert.rejects(saveRefreshToken(config, "1//test-token"), /cambió/);
    assert.match(await readFile(path, "utf8"), /EXTERNAL_CHANGE=preserved/);
  });
  await temporaryFiles(async (path, credentialsPath) => {
    await writeFile(path, `${envText}GMAIL_OAUTH_REFRESH_TOKEN=\n`);
    await assert.rejects(readConfiguration(path, credentialsPath), /exactamente una/);
  });
  await temporaryFiles(async (path, credentialsPath) => {
    await writeFile(credentialsPath, JSON.stringify({ web: { client_id: "other", client_secret: "other" } }));
    await assert.rejects(readConfiguration(path, credentialsPath), /no coinciden/);
  });
});
