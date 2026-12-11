const test = require("node:test");
const assert = require("node:assert/strict");

let sendWivoltaEmail;
async function loadSender() {
  if (!sendWivoltaEmail) {
    const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "api", "send-email.js"), "utf8");
    const url = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
    sendWivoltaEmail = (await import(url)).sendWivoltaEmail;
  }
  return sendWivoltaEmail;
}
function env(overrides) {
  const keys = ["BREVO_API_KEY", "WIVOLTA_FROM_EMAIL", "WIVOLTA_FROM_NAME"];
  const old = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  for (const k of keys) {
    if (Object.hasOwn(overrides, k)) process.env[k] = overrides[k];
    else delete process.env[k];
  }
  return () => { for (const [k,v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
}

test("Brevo sender reports missing configuration without making a network request", async () => {
  const restore = env({ WIVOLTA_FROM_EMAIL: "wivolta.parceiros@gmail.com" });
  const oldFetch = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; throw new Error("must not call"); };
  try {
    const send = await loadSender();
    const result = await send({ subject: "Wivolta internal test", text: "Internal test" });
    assert.deepEqual(result, { ok: false, configured: false, reason: "not_configured" });
    assert.equal(calls, 0);
  } finally { global.fetch = oldFetch; restore(); }
});

test("Brevo sender posts only to the internal mailbox and returns the provider message ID", async () => {
  const restore = env({ BREVO_API_KEY: "mock-key", WIVOLTA_FROM_EMAIL: "wivolta.parceiros@gmail.com", WIVOLTA_FROM_NAME: "Wivolta" });
  const oldFetch = global.fetch; let request;
  global.fetch = async (url, options) => {
    request = { url: String(url), options, body: JSON.parse(options.body) };
    return { ok: true, status: 201, json: async () => ({ messageId: "mock-message-id" }) };
  };
  try {
    const send = await loadSender();
    const result = await send({ subject: "Wivolta internal test", text: "Internal test" });
    assert.equal(result.ok, true);
    assert.equal(result.messageId, "mock-message-id");
    assert.equal(request.url, "https://api.brevo.com/v3/smtp/email");
    assert.deepEqual(request.body.to, [{ email: "wivolta.parceiros@gmail.com" }]);
    assert.equal(request.body.sender.email, "wivolta.parceiros@gmail.com");
    assert.equal(request.options.headers["api-key"], "mock-key");
  } finally { global.fetch = oldFetch; restore(); }
});

test("Brevo sender surfaces provider rejection without claiming delivery", async () => {
  const restore = env({ BREVO_API_KEY: "mock-key", WIVOLTA_FROM_EMAIL: "wivolta.parceiros@gmail.com" });
  const oldFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ message: "unauthorized" }) });
  try {
    const send = await loadSender();
    const result = await send({ subject: "Wivolta internal test", text: "Internal test" });
    assert.deepEqual(result, { ok: false, configured: true, status: 401, reason: "provider_rejected" });
  } finally { global.fetch = oldFetch; restore(); }
});

test("Brevo sender distinguishes network failure", async () => {
  const restore = env({ BREVO_API_KEY: "mock-key", WIVOLTA_FROM_EMAIL: "wivolta.parceiros@gmail.com" });
  const oldFetch = global.fetch;
  global.fetch = async () => { throw new Error("network down"); };
  try {
    const send = await loadSender();
    const result = await send({ subject: "Wivolta internal test", text: "Internal test" });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "network_error");
  } finally { global.fetch = oldFetch; restore(); }
});
