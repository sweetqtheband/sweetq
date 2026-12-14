import { randomBytes } from "node:crypto";
import { lstat, open, readFile, rename, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";
import dotenv from "dotenv";

const tokenLine = /^[ \t]*(?:export[ \t]+)?GMAIL_OAUTH_REFRESH_TOKEN[ \t]*=[^\r\n]*$/gm;

export async function readConfiguration(path, credentialsPath) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("El archivo de entorno debe ser un archivo normal.");
  const original = await readFile(path, "utf8");
  const parsed = dotenv.parse(original);
  if (!parsed.GMAIL_OAUTH_CLIENT_ID || !parsed.GMAIL_OAUTH_CLIENT_SECRET) {
    throw new Error("Faltan GMAIL_OAUTH_CLIENT_ID o GMAIL_OAUTH_CLIENT_SECRET.");
  }
  if ([...original.matchAll(tokenLine)].length !== 1) {
    throw new Error("Debe existir exactamente una variable GMAIL_OAUTH_REFRESH_TOKEN.");
  }
  if (parsed.GMAIL_OAUTH_REFRESH_TOKEN) {
    throw new Error("Ya existe un refresh token; no se sustituirá automáticamente.");
  }
  const credentialsText = await readFile(credentialsPath, "utf8");
  let botCredentials;
  try {
    botCredentials = JSON.parse(credentialsText);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error("El archivo de credenciales del bot no es JSON válido.");
  }
  if (parsed.GMAIL_OAUTH_CLIENT_ID !== botCredentials.web?.client_id ||
      parsed.GMAIL_OAUTH_CLIENT_SECRET !== botCredentials.web?.client_secret) {
    throw new Error("Las credenciales del dashboard no coinciden con el cliente OAuth del bot.");
  }
  return { path, original };
}

export async function findBotRefreshToken(collection) {
  const record = await collection.findOne(
    { service: "google" },
    { sort: { $natural: -1 }, projection: { _id: 0, "tokens.refresh_token": 1 } }
  );
  const token = record?.tokens?.refresh_token;
  if (typeof token !== "string" || !token) {
    throw new Error("El bot no tiene un refresh token de Google en su base local; no se ha modificado el entorno.");
  }
  if (!/^[A-Za-z0-9._~+/=-]+$/.test(token)) {
    throw new Error("El refresh token no es compatible con el formato de entorno; no se ha modificado el archivo.");
  }
  return token;
}

export async function saveRefreshToken(config, token) {
  if (!/^[A-Za-z0-9._~+/=-]+$/.test(token)) throw new Error("El formato del refresh token no es válido.");
  if ((await readFile(config.path, "utf8")) !== config.original) {
    throw new Error("El archivo de entorno cambió durante la importación; no se ha sobrescrito.");
  }
  const updated = config.original.replace(tokenLine, `GMAIL_OAUTH_REFRESH_TOKEN=${token}`);
  const temporary = join(dirname(config.path), `.gmail-oauth-${randomBytes(16).toString("hex")}.tmp`);
  let file;
  try {
    file = await open(temporary, "wx", 0o600);
    await file.writeFile(updated, "utf8");
    await file.sync();
    await file.close();
    file = undefined;
    if ((await readFile(config.path, "utf8")) !== config.original) {
      throw new Error("El archivo de entorno cambió durante la importación; no se ha sobrescrito.");
    }
    await rename(temporary, config.path);
  } finally {
    if (file) await file.close();
    try {
      await unlink(temporary);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
}

export async function importBotToken(path = resolve(".env.local")) {
  const credentialsPath = fileURLToPath(new URL("../../bot/app/credentials/credentials.json", import.meta.url));
  const config = await readConfiguration(path, credentialsPath);
  const client = new MongoClient("mongodb://127.0.0.1:27017", { serverSelectionTimeoutMS: 3000 });
  try {
    await client.connect();
    const token = await findBotRefreshToken(client.db("SweetQ").collection("codes"));
    await saveRefreshToken(config, token);
    console.log("Refresh token del bot guardado en .env.local; verifica la cuenta y los permisos antes de usarlo.");
  } finally {
    await client.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  importBotToken().catch((error) => {
    console.error(error instanceof Error ? error.message : "La importación falló.");
    process.exitCode = 1;
  });
}
