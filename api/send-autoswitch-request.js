const INTERNAL_TO = "wivolta.parceiros@gmail.com";
const clean = (value, max = 500) => String(value ?? "").trim().slice(0, max);
function validEmail(value) {
  return /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(value);
}
function escapeHtml(value) {
  return clean(value).replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
}
async function sendEmail(apiKey, payload) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Wivolta Resend failure", response.status, String(result?.message || result?.name || "").slice(0, 180));
    throw new Error("O serviço de email recusou o envio (" + response.status + ").");
  }
  return result;
}
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.WIVOLTA_FROM_EMAIL;
  if (!apiKey || !from) return res.status(503).json({ error: "O serviço de email não está configurado neste ambiente." });
  try {
    let body = req.body;
    if (typeof body === "string") body = JSON.parse(body);
    const client = body?.client || {};
    const requestId = clean(body?.requestId, 80);
    const signature = String(body?.signature || "");
    if (!requestId || !clean(client.name, 120) || !clean(client.phone, 40) || !clean(body?.authorizationText, 1200)) {
      return res.status(400).json({ error: "Faltam dados obrigatórios do pedido." });
    }
    const match = signature.match(/^data:image\\/png;base64,([A-Za-z0-9+/=]+)$/);
    if (!match || match[1].length > 500000) return res.status(400).json({ error: "A assinatura não é válida." });
    const fields = [
      ["Referência", requestId], ["Cliente", client.name], ["Email", client.email],
      ["Telefone", client.phone], ["Segmento", client.segment], ["Energia", client.energy],
      ["Serviço solicitado", client.mode], ["Fornecedor de origem", client.currentSupplier],
      ["Fornecedor de destino", client.destinationSupplier], ["Plano de destino", client.destinationPlan],
      ["Plano atual", client.currentPlan], ["Potência (kVA)", client.power],
      ["Ciclo", client.cycle], ["Fim do desconto", client.discountEnd],
      ["Fim da fidelização", client.loyaltyEnd], ["Consentimento em", body.consentAt]
    ];
    const text = ["Novo pedido de acompanhamento Wivolta", "", ...fields.map(([label, value]) => label + ": " + clean(value || "Por confirmar")), "", "Texto aceite:", clean(body.authorizationText, 1200), "", "A imagem da assinatura do titular segue anexada.", "Este pedido não é uma procuração para mudar de fornecedor."].join("\\n");
    const html = "<h2>Novo pedido Wivolta</h2><table>" + fields.map(([label, value]) => "<tr><td><b>" + escapeHtml(label) + "</b></td><td>" + escapeHtml(value || "Por confirmar") + "</td></tr>").join("") + "</table><p><b>Texto aceite:</b><br>" + escapeHtml(body.authorizationText) + "</p><p>A assinatura do titular segue em anexo. Este pedido não é uma procuração para mudar de fornecedor.</p>";
    const attachment = [{ filename: "assinatura-pedido-" + requestId.slice(0, 8) + ".png", content: match[1] }];
    const internal = await sendEmail(apiKey, {
      from, to: [INTERNAL_TO], subject: "[Wivolta] Novo pedido — " + clean(client.name, 120) + " — " + requestId.slice(0, 8),
      text, html, attachments: attachment
    });
    let customerCopy = false;
    if (validEmail(clean(client.email, 160))) {
      try {
        await sendEmail(apiKey, {
          from, to: [clean(client.email, 160)], subject: "Recebemos o seu pedido — Wivolta",
          text: "Olá " + clean(client.name, 120) + ",\\n\\nRecebemos o seu pedido de acompanhamento (referência " + requestId + "). A equipa Wivolta irá confirmar os dados e contactar-lhe.\\n\\nA assinatura anexada confirma o pedido de acompanhamento, não constitui procuração nem autoriza uma mudança de fornecedor.\\n\\nWivolta",
          attachments: attachment
        });
        customerCopy = true;
      } catch (error) {
        console.error("Wivolta customer receipt failure", String(error?.message || error).slice(0, 180));
      }
    }
    return res.status(200).json({ ok: true, internalEmailId: internal.id || null, customerCopy });
  } catch (error) {
    console.error("Wivolta notification error", String(error?.message || error).slice(0, 180));
    return res.status(502).json({ error: error.message || "Não foi possível enviar a notificação." });
  }
}
