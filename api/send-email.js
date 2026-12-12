const DESTINATION = "wivolta.energias@gmail.com";

// Diagnóstico sem segredos: só provider, status HTTP e código/mensagem curta
// do provider (nunca chaves, nunca corpo completo).
const short = (v, max = 180) => String(v ?? "").replace(/\s+/g, " ").slice(0, max);

async function postJson(url, headers, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: { accept: "application/json", "content-type": "application/json", ...headers },
      body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    return { response, result };
  } finally {
    clearTimeout(timeout);
  }
}

async function sendViaBrevo({ subject, text, html, attachments, to, from, fromName }) {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey || !from) return { ok: false, configured: false, provider: "brevo", reason: "not_configured" };
  const payload = {
    sender: { name: fromName, email: from },
    to: [{ email: to }],
    subject,
    ...(html ? { htmlContent: html } : { textContent: text || "" }),
    ...(attachments.length ? { attachment: attachments.map(file => ({ name: file.filename || file.name, content: file.content })) } : {})
  };
  try {
    const { response, result } = await postJson("https://api.brevo.com/v3/smtp/email", { "api-key": apiKey }, payload);
    if (!response.ok) {
      const code = short(result?.code || "provider_error", 60);
      console.error("Wivolta email failed", "provider=brevo", "status=" + response.status, "code=" + code, short(result?.message));
      return { ok: false, configured: true, provider: "brevo", status: response.status, code, reason: "provider_rejected" };
    }
    return { ok: true, configured: true, provider: "brevo", messageId: result?.messageId || null };
  } catch (error) {
    const reason = error?.name === "AbortError" ? "timeout" : "network_error";
    console.error("Wivolta email error", "provider=brevo", reason, short(error?.message));
    return { ok: false, configured: true, provider: "brevo", reason };
  }
}

async function sendViaResend({ subject, text, html, attachments, to, from, fromName }) {
  const apiKey = process.env.RESEND_API_KEY;
  // Resend exige remetente de domínio verificado; RESEND_FROM_EMAIL permite
  // usar esse remetente sem mexer no remetente Brevo (WIVOLTA_FROM_EMAIL).
  const resendFrom = process.env.RESEND_FROM_EMAIL || from;
  if (!apiKey || !resendFrom) return { ok: false, configured: false, provider: "resend", reason: "not_configured" };
  const payload = {
    from: fromName + " <" + resendFrom + ">",
    to: [to],
    subject,
    ...(html ? { html } : { text: text || "" }),
    ...(attachments.length ? { attachments: attachments.map(file => ({ filename: file.filename || file.name, content: file.content })) } : {})
  };
  try {
    const { response, result } = await postJson("https://api.resend.com/emails", { Authorization: "Bearer " + apiKey }, payload);
    if (!response.ok) {
      const code = short(result?.name || result?.code || "provider_error", 60);
      console.error("Wivolta email failed", "provider=resend", "status=" + response.status, "code=" + code, short(result?.message));
      return { ok: false, configured: true, provider: "resend", status: response.status, code, reason: "provider_rejected" };
    }
    return { ok: true, configured: true, provider: "resend", messageId: result?.id || null };
  } catch (error) {
    const reason = error?.name === "AbortError" ? "timeout" : "network_error";
    console.error("Wivolta email error", "provider=resend", reason, short(error?.message));
    return { ok: false, configured: true, provider: "resend", reason };
  }
}

export async function sendWivoltaEmail({ subject, text, html, attachments = [], to = DESTINATION }) {
  const from = process.env.WIVOLTA_FROM_EMAIL;
  const fromName = process.env.WIVOLTA_FROM_NAME || "Wivolta";
  const args = { subject, text, html, attachments, to, from, fromName };

  // Brevo primeiro; se rejeitar (ex.: 401 IP não reconhecido — os IPs
  // serverless da Vercel rodam) ou não estiver configurado, tenta Resend.
  const brevo = await sendViaBrevo(args);
  if (brevo.ok) return brevo;
  const resend = await sendViaResend(args);
  if (resend.ok) return { ...resend, fallbackFrom: brevo.provider, brevoStatus: brevo.status || null, brevoReason: brevo.reason };
  if (!brevo.configured && !resend.configured) return { ok: false, configured: false, reason: "not_configured" };
  return {
    ok: false,
    configured: true,
    reason: "provider_rejected",
    provider: resend.configured ? "resend" : "brevo",
    status: (resend.configured ? resend.status : brevo.status) || null,
    code: (resend.configured ? resend.code : brevo.code) || null,
    brevo: { status: brevo.status || null, code: brevo.code || null, reason: brevo.reason },
    resend: { status: resend.status || null, code: resend.code || null, reason: resend.reason }
  };
}
