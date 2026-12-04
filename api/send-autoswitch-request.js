function json(res, status, body) {
  return res.status(status).setHeader("Cache-Control", "no-store").json(body);
}

function clean(value, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function signatureAttachment(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const buffer = Buffer.from(match[1], "base64");
  if (!buffer.length || buffer.length > 700000) return null;
  return { filename: "assinatura-cliente.png", content: buffer.toString("base64") };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "Método não permitido." });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.WIVOLTA_FROM_EMAIL;
  if (!apiKey || !from) {
    return json(res, 503, { error: "O envio de email não está configurado neste ambiente. O pedido ficou guardado na plataforma." });
  }

  try {
    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const requestId = clean(body?.requestId, 100);
    const client = body?.client && typeof body.client === "object" ? body.client : {};
    const name = clean(client.name, 120);
    const email = clean(client.email, 160);
    const phone = clean(client.phone, 40);
    const signature = signatureAttachment(body?.signature);
    if (!requestId || !name || !phone || !signature) {
      return json(res, 400, { error: "Pedido incompleto: falta referência, nome, telefone ou assinatura válida." });
    }

    const lines = [
      "Novo pedido Wivolta — requer validação humana",
      "",
      "Referência: " + requestId,
      "Nome: " + name,
      "Telefone: " + phone,
      "Email: " + (email || "Não indicado"),
      "Segmento: " + clean(client.segment, 40),
      "Energia: " + clean(client.energy, 40),
      "Serviço pretendido: " + clean(client.mode, 40),
      "Comercializador atual: " + clean(client.currentSupplier, 120),
      "Comercializador de destino: " + clean(client.destinationSupplier, 120),
      "Plano de destino: " + clean(client.destinationPlan, 120),
      "Plano atual: " + clean(client.currentPlan, 120),
      "Potência: " + clean(String(client.power ?? ""), 30) + " kVA",
      "Ciclo: " + clean(client.cycle, 40),
      "Fim do desconto: " + clean(client.discountEnd, 30),
      "Fim da fidelização: " + clean(client.loyaltyEnd, 30),
      "",
      "Texto aceite: " + clean(body?.authorizationText, 1500),
      "Consentimento registado em: " + clean(body?.consentAt, 50),
      "",
      "IMPORTANTE: esta assinatura regista um pedido de acompanhamento/pré-adesão. Não constitui, por si só, procuração nem autorização para mudar o fornecedor. Não executar qualquer mudança sem validação jurídica e autorização autónoma adequada."
    ];

    const internal = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        // Destinatário temporário enquanto o Resend usa o remetente de teste.
        to: ["wivolta.parceiros@gmail.com"],
        subject: "Wivolta — pedido " + requestId,
        text: lines.join("\n"),
        attachments: [signature]
      })
    });
    const internalResult = await internal.json().catch(() => ({}));
    if (!internal.ok) {
      console.error("Wivolta internal email failed", internal.status, clean(internalResult?.message, 200));
      return json(res, 502, { error: "O pedido ficou guardado, mas o email interno não foi enviado. Consulte o painel Wivolta." });
    }

    let customerEmailSent = false;
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      const customer = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: [email],
          subject: "Recebemos o seu pedido — Wivolta",
          text: "Olá " + name + ",\n\nRecebemos o seu pedido de acompanhamento (referência " + requestId + "). A equipa Wivolta irá rever os dados e contactar-lhe. Este registo não altera o seu contrato nem muda o fornecedor.\n\nWivolta"
        })
      });
      customerEmailSent = customer.ok;
      if (!customer.ok) console.error("Wivolta customer confirmation email failed", customer.status);
    }

    return json(res, 200, { ok: true, requestId, internalEmailSent: true, customerEmailSent });
  } catch (error) {
    console.error("Wivolta email route error", clean(error?.message || String(error), 180));
    return json(res, 500, { error: "Erro interno no envio do pedido. Consulte o painel Wivolta." });
  }
}
