import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import dotenv from "dotenv";

const names = ["GMAIL_OAUTH_CLIENT_ID", "GMAIL_OAUTH_CLIENT_SECRET", "GMAIL_OAUTH_REFRESH_TOKEN", "GMAIL_OAUTH_ENCRYPTION_KEY"];

for (const filename of ["deploy.yml", "update-env.yml"]) {
  test(`${filename} validates and forwards Gmail configuration safely`, () => {
    const workflow = readFileSync(new URL(`../../.github/workflows/${filename}`, import.meta.url), "utf8");
    const match = workflow.match(/- name: Validar configuración OAuth de Gmail\n\s+shell: bash\n\s+run: \|\n([\s\S]*?)\n      - name:/);
    assert.ok(match, "Gmail validation step is missing");
    const validation = match[1].split("\n").map((line) => line.replace(/^ {10}/, "")).join("\n");
    const forward = workflow.match(/^\s+envs: (.+)$/m)?.[1].split(",");
    for (const name of names) {
      assert.ok(workflow.includes(`${name}: \${{ secrets.${name} }}`));
      assert.ok(forward?.includes(name));
    }

    const run = (values: string[]) => spawnSync("bash", ["-c", validation], {
      env: { PATH: process.env.PATH ?? "", ...Object.fromEntries(names.map((name, i) => [name, values[i] ?? ""])) },
      encoding: "utf8",
    });
    assert.equal(run(["", "", ""]).status, 0);
    assert.equal(run(["client.apps.googleusercontent.com", "secret-123", ""]).status, 0);
    assert.equal(run(["client.apps.googleusercontent.com", "secret-123", "1//test_ABC-123"]).status, 0);
    assert.equal(run(["client", "secret", "", "A".repeat(43)]).status, 0);
    for (const values of [
      ["client", "", ""], ["", "secret", ""], ["", "", "token"],
      ["client", "secret", "bad'; echo injected"], ["client", "secret", "bad\nvalue"],
      ["client", "secret", "", "bad-key"],
    ]) {
      assert.equal(run(values).status, 1);
    }

    const writes = workflow.split("\n").filter((line) =>
      names.some((name) => line.trim() === `printf "${name}=%s\\n" "$${name}"`)
    );
    assert.equal(writes.length, names.length);
    const env = {
      PATH: process.env.PATH ?? "",
      GMAIL_OAUTH_CLIENT_ID: "client.apps.googleusercontent.com",
      GMAIL_OAUTH_CLIENT_SECRET: "secret-123",
      GMAIL_OAUTH_REFRESH_TOKEN: "1//test_ABC-123",
      GMAIL_OAUTH_ENCRYPTION_KEY: "A".repeat(43),
    };
    const output = execFileSync("bash", ["-c", writes.join("\n")], { env, encoding: "utf8" });
    assert.deepEqual(dotenv.parse(output), Object.fromEntries(names.map((name) => [name, env[name as keyof typeof env]])));

    const guard = workflow.match(/ {12}if \[ -f \.env\.production \]; then\n[\s\S]*?\n {12}fi\n {12}umask/);
    assert.ok(guard, "Existing production credentials must be protected");
    const directory = mkdtempSync(join(tmpdir(), "gmail-workflow-test-"));
    try {
      writeFileSync(join(directory, ".env.production"), `GMAIL_OAUTH_CLIENT_ID=old-id\nGMAIL_OAUTH_CLIENT_SECRET=old-secret\nGMAIL_OAUTH_REFRESH_TOKEN=old-token\nGMAIL_OAUTH_ENCRYPTION_KEY=${env.GMAIL_OAUTH_ENCRYPTION_KEY}\n`);
      const command = guard[0].replace(/\n {12}umask$/, "");
      assert.equal(spawnSync("bash", ["-c", command], { cwd: directory, env }).status, 0);
      assert.equal(spawnSync("bash", ["-c", command], { cwd: directory, env: { ...env, GMAIL_OAUTH_REFRESH_TOKEN: "" } }).status, 1);
      assert.equal(spawnSync("bash", ["-c", command], { cwd: directory, env: { ...env, GMAIL_OAUTH_ENCRYPTION_KEY: "B".repeat(42) + "A" } }).status, 1);
    } finally {
      rmSync(directory, { recursive: true });
    }
  });
}
