// Configuration errors report field names only, never connection strings or credentials.
const env = process.env;
const required = [
  "DATABASE_URL",
  "FIVE_ADMIN_HMAC_KEY_BASE64",
  "FIVE_ANALYTICS_HMAC_KEY_BASE64",
  "FIVE_WECHAT_APP_ID",
  "FIVE_WECHAT_APP_SECRET",
  "FIVE_PUBLIC_WEB_ORIGIN",
  "FIVE_POSTER_ASSET_ORIGIN",
  "FIVE_ASSET_STORAGE",
  "FIVE_ADMIN_TRUSTED_ORIGINS",
];
if (env.FIVE_ASSET_STORAGE !== "cos") {
  throw new Error(
    "CloudRun HTTP requires FIVE_ASSET_STORAGE=cos; ephemeral local storage is not supported",
  );
}
required.push("FIVE_COS_BUCKET", "FIVE_COS_REGION");
const cosAuth = env.FIVE_COS_AUTH ?? "static";
if (cosAuth === "static") required.push("FIVE_COS_SECRET_ID", "FIVE_COS_SECRET_KEY");
else if (cosAuth !== "cloudrun") throw new Error("FIVE_COS_AUTH must be static or cloudrun");
const missing = required.filter(
  (key) => !env[key]?.trim() || /REPLACE_ME|example\.com/u.test(env[key]),
);
if (missing.length)
  throw new Error(`Configure these fields before deployment: ${missing.join(", ")}`);
for (const name of ["FIVE_ADMIN_HMAC_KEY_BASE64", "FIVE_ANALYTICS_HMAC_KEY_BASE64"]) {
  const bytes = Buffer.from(env[name], "base64");
  if (bytes.length !== 32 || bytes.toString("base64") !== env[name])
    throw new Error(`Invalid ${name}`);
}
if (!/^postgres(?:ql)?:\/\//u.test(env.DATABASE_URL))
  throw new Error("DATABASE_URL must use PostgreSQL");
for (const name of ["FIVE_PUBLIC_WEB_ORIGIN", "FIVE_POSTER_ASSET_ORIGIN"]) {
  let valid = false;
  try {
    const url = new URL(env[name]);
    valid = url.protocol === "https:" && !url.username && !url.password;
  } catch {
    /* handled without exposing the value */
  }
  if (!valid) throw new Error(`${name} must be an HTTPS URL without credentials`);
}
if (env.PORT && env.HTTP_PORT && env.PORT !== env.HTTP_PORT)
  throw new Error("PORT and HTTP_PORT must match");
const port = env.PORT ?? env.HTTP_PORT ?? "8080";
if (!/^\d+$/u.test(port) || Number(port) < 1 || Number(port) > 65535)
  throw new Error("Invalid HTTP port");
env.HTTP_PORT = port;
await import("../apps/backend/dist/main-http.js");
