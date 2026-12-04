function json(res, status, body) {
  return res.status(status).setHeader("Cache-Control", "no-store").json(body);
}
function clean(value, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "Método não permitido." });
  }
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const nome = clean(body?.nome, 120);
  const email = clean(body?.email, 160);
  const telefone = clean(body?.telefone, 40);
  const assunto = clean(body?.assunto, 120);
  const mensagem = clean(body?.mensagem, 3000);
  const origem = clean(body?.origem, 120) || "site-wivolta";
  if (!nome || !assunto || !mensagem || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return json(res, 400, { error: "Indique nome, assunto e mensagem; confirme também o email." });
  }
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return json(res, 503, { error: "O registo de contactos não está configurado neste ambiente. Não feche esta página; tente novamente mais tarde." });
  try {
    const saved = await fetch(url.replace(/\/$/, "") + "/rest/v1/wivolta_contact_requests", {
      method: "POST",
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ nome, email: email || null, telefone: telefone || null, assunto, mensagem, origem })
    });
    const rows = await saved.json().catch(() => []);
    if (!saved.ok || !Array.isArray(rows) || !rows[0]?.id) {
      console.error("Wivolta contact persistence failed", saved.status);
      return json(res, 502, { error: "Não foi possível guardar o contacto. Tente novamente." });
    }
    const requestId = rows[0].id;
    let emailSent = false;
    let notificationError = null;
    const apiKey = process.env.RESEND_API_KEY, from = process.env.WIVOLTA_FROM_EMAIL;
    if (apiKey && from) {
      try {
        const notice = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: ["wivolta.parceiros@gmail.com"], subject: "Novo contacto Wivolta — " + assunto,
            text: ["Novo contacto guardado na plataforma Wivolta", "Referência: " + requestId, "Origem: " + origem,
              "Nome: " + nome, "Email: " + (email || "Não indicado"), "Telefone: " + (telefone || "Não indicado"),
              "Assunto: " + assunto, "", "Mensagem:", mensagem].join("\n") })
        });
        const noticeBody = await notice.json().catch(() => ({}));
        emailSent = notice.ok;
        if (!notice.ok) { notificationError = { status: notice.status, code: clean(noticeBody?.name || noticeBody?.code, 80), message: clean(noticeBody?.message, 240) }; console.error("Wivolta contact notification failed", JSON.stringify(notificationError)); }
        else console.log("Wivolta contact notification accepted", JSON.stringify({ requestId, emailId: noticeBody?.id || null }));
      } catch (error) { console.error("Wivolta contact notification error", clean(error?.message, 160)); }
    }
    return json(res, 200, { ok: true, requestId, saved: true, emailSent, notification: emailSent ? "accepted" : (apiKey && from ? "failed" : "not_configured"), notificationError });
  } catch (error) {
    console.error("Wivolta contact endpoint error", clean(error?.message, 160));
    return json(res, 500, { error: "Erro ao registar o contacto. Tente novamente." });
  }
}
