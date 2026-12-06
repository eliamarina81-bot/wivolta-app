import { sendWivoltaEmail } from "./send-email.js";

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
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  if (!body?.client || !body?.file?.data) {
    return json(res, 400, { error: "Pedido ou fatura em falta." });
  }
  const raw = String(body.file.data);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw) || raw.length > 4_100_000) {
    return json(res, 413, { error: "Ficheiro inválido ou demasiado grande (máximo 3 MB)." });
  }
  const allowed = ["application/pdf", "image/jpeg", "image/png"];
  if (!allowed.includes(body.file.type)) {
    return json(res, 415, { error: "Formato não suportado. Use PDF, JPG ou PNG." });
  }

  const fields = body.client;
  const safe = value => clean(String(value ?? "Não indicado"), 500) || "Não indicado";
  const attachment = {
    filename: clean(body.file.name, 100).replace(/[^\w.() -]/g, "_") || "fatura",
    content: raw
  };
  const text = [
    "Novo pedido de análise — Wivolta",
    "",
    "Tipo de cliente: " + safe(fields.customerType),
    "Nome/empresa: " + safe(fields.name),
    "Telefone: " + safe(fields.phone),
    "Email: " + safe(fields.email),
    "NIF/NIPC: " + safe(fields.nif),
    "Serviço: " + safe(fields.service),
    "Comercializador atual: " + safe(fields.supplier),
    "Comercializador pretendido: " + safe(fields.destination),
    "CPE: " + safe(fields.cpe),
    "CUI: " + safe(fields.cui),
    "Potência: " + safe(fields.power),
    "Observações: " + safe(fields.notes),
    "",
    "A fatura foi anexada pelo cliente ao pedido."
  ].join("\n");

  const notice = await sendWivoltaEmail({
    subject: "Pedido de análise Wivolta — " + safe(fields.name),
    text,
    attachments: [attachment]
  });
  if (!notice.ok) {
    return json(res, notice.configured ? 502 : 503, {
      ok: false,
      emailSent: false,
      error: notice.configured
        ? "O pedido não foi enviado por email. O fornecedor de email recusou o envio; consulte os registos do servidor."
        : "O pedido não foi enviado por email: falta configurar a chave do fornecedor de email no ambiente Preview."
    });
  }
  return json(res, 200, { ok: true, emailSent: true, messageId: notice.messageId || null });
}
