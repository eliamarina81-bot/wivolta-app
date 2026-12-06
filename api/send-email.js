const DESTINATION = "wivolta.parceiros@gmail.com";

export async function sendWivoltaEmail({ subject, text, html, attachments = [], to = DESTINATION }) {
  const apiKey = process.env.BREVO_API_KEY;
  const from = process.env.WIVOLTA_FROM_EMAIL;
  if (!apiKey || !from) return { ok: false, configured: false, reason: "not_configured" };

  const payload = {
    sender: { name: process.env.WIVOLTA_FROM_NAME || "Wivolta", email: from },
    to: [{ email: to }],
    subject,
    ...(html ? { htmlContent: html } : { textContent: text || "" }),
    ...(attachments.length ? { attachment: attachments.map(file => ({ name: file.filename || file.name, content: file.content })) } : {})
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      signal: controller.signal,
      headers: { "api-key": apiKey, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("Wivolta Brevo email failed", response.status, String(result?.message || result?.code || "provider_error").slice(0, 180));
      return { ok: false, configured: true, status: response.status, reason: "provider_rejected" };
    }
    return { ok: true, configured: true, messageId: result?.messageId || null };
  } catch (error) {
    const reason = error?.name === "AbortError" ? "timeout" : "network_error";
    console.error("Wivolta Brevo email error", reason, String(error?.message || error).slice(0, 180));
    return { ok: false, configured: true, reason };
  } finally {
    clearTimeout(timeout);
  }
}
