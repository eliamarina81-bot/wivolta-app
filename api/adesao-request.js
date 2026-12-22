import { sendWivoltaEmail } from "./send-email.js";

function json(res, status, body) {
  return res.status(status).setHeader("Cache-Control", "no-store").json(body);
}
const clean = (v, max = 500) => typeof v === "string" ? v.trim().slice(0, max) : "";
const num = v => Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null;

export default async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return json(res, 405, { error: "Método não permitido." }); }
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const r = body?.request && typeof body.request === "object" ? body.request : null;
  const titular = r?.titular || {}, contrato = r?.contrato || {};
  const ofertas = Array.isArray(r?.ofertasDestino) && r.ofertasDestino.length ? r.ofertasDestino : (r?.ofertaDestino ? [r.ofertaDestino] : []);
  const nome = clean(titular.nome, 120), email = clean(titular.email, 160), telefone = clean(titular.telemovel, 40);
  if (!r || !nome || !telefone || !ofertas.length || r?.consentimento?.rgpd !== true) {
    return json(res, 400, { error: "Pedido incompleto: falta titular, contacto, oferta escolhida ou consentimento." });
  }
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return json(res, 503, { saved: false, error: "O registo de pedidos não está configurado neste ambiente. O pedido NÃO foi guardado; fala connosco no WhatsApp 932 624 827." });

  const energias = Array.isArray(contrato.energiasAMudar) && contrato.energiasAMudar.length
    ? contrato.energiasAMudar
    : [...new Set(ofertas.flatMap(o => o.tipo === "dual" ? ["electricidade", "gas"] : [o.tipo]))];
  const energia = energias.includes("electricidade") && energias.includes("gas") ? "dual"
    : energias.includes("gas") ? "gas" : "eletricidade";
  const destino = ofertas.map(o => clean(o.comercializador, 120)).filter(Boolean).join(" + ");
  const planoDestino = ofertas.map(o => clean(o.plano, 160)).filter(Boolean).join(" + ");
  const consentAt = clean(r.consentimento?.aceiteEm, 50) || new Date().toISOString();
  const pendentes = (Array.isArray(r.pendentes) ? r.pendentes : [])
    .filter(p => p && ["cpe", "cui"].includes(clean(p.campo, 10)))
    .map(p => ({ campo: clean(p.campo, 10), estado: "por_confirmar", motivo: clean(p.motivo, 30) || "em_falta" }));
  const payload = {
    nome, telefone, email: email || null, energia, segmento_cliente: "residencial",
    comercializador_atual: clean(contrato.comercializadorAtual, 120) || null,
    comercializador_destino: destino || null, plano_destino: planoDestino || null,
    estado_mudanca: "proposta_identificada",
    potencia_kva: num(contrato.potenciaKva),
    ciclo_horario: clean(contrato.cicloHorario, 40) || null,
    consentimento_acompanhamento: true, consentimento_rgpd: true,
    modo_servico: "acompanhamento", procuracao_estado: "nao_emitida", procuracao_versao: null, procuracao_aceite_em: null,
    criterios_autoswitch: {
      origem: clean(r.origem, 40) || "adesao-site", requerer_validacao_humana: true,
      energias_a_mudar: energias, ofertas_destino: ofertas,
      contrato: { tipo_fatura: contrato.tipo || null, cpe: clean(contrato.cpe, 30) || null, cui: clean(contrato.cui, 30) || null,
        potencia_kva: num(contrato.potenciaKva), ciclo: clean(contrato.cicloHorario, 40) || null, escalao_gas: num(contrato.escalaoGas), pendentes },
      titular: { nif: clean(titular.nif, 20) || null, morada_fornecimento: clean(titular.moradaFornecimento || titular.morada, 300) || null,
        morada_faturacao: clean(titular.moradaFaturacao, 300) || null }
    },
    autorizacao_texto: "Autorizo o tratamento dos dados pessoais indicados para preparar e acompanhar este pedido de adesão. Esta autorização não permite mudar de comercializador sem a minha aprovação expressa.",
    consentimento_em: consentAt
  };
  try {
    const saved = await fetch(url.replace(/\/$/, "") + "/rest/v1/wivolta_pedidos_autoswitch", {
      method: "POST",
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify(payload)
    });
    const rows = await saved.json().catch(() => []);
    if (!saved.ok || !Array.isArray(rows) || !rows[0]?.id) {
      console.error("Wivolta adhesion persistence failed", saved.status);
      return json(res, 502, { saved: false, error: "Não foi possível guardar o pedido. Tenta outra vez ou fala connosco no WhatsApp 932 624 827." });
    }
    const requestId = rows[0].id;
    const ofertasTxt = ofertas.map(o => `- ${clean(o.comercializador, 120)} — ${clean(o.plano, 160)} (${clean(o.tipo, 20)})`).join("\n");
    const notice = await sendWivoltaEmail({
      subject: "Novo pedido de adesão Wivolta — " + requestId,
      text: ["Novo pedido de adesão guardado — requer validação humana", "", "Referência: " + requestId,
        "Nome: " + nome, "Telefone: " + telefone, "Email: " + (email || "Não indicado"),
        "Energia(s) a mudar: " + energia, "Comercializador atual: " + (payload.comercializador_atual || "Não indicado"),
        "Oferta(s) escolhida(s):", ofertasTxt,
        ...(pendentes.length ? ["", "PENDENTE: confirmar " + pendentes.map(p => p.campo.toUpperCase()).join(" e ") + " com o cliente antes de avançar a adesão."] : []), "",
        "IMPORTANTE: pedido de adesão com acompanhamento. Não mudar de comercializador sem aprovação expressa do cliente e validação do processo com a comercializadora."].join("\n")
    });
    let customerEmailSent = false;
    if (email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      const customer = await sendWivoltaEmail({
        to: email,
        subject: "Recebemos o teu pedido — Wivolta",
        text: "Olá " + nome + ",\n\nRecebemos o teu pedido de adesão (referência " + requestId + ").\nOferta(s) escolhida(s):\n" + ofertasTxt +
          "\n\nVamos rever os dados e contactar-te antes de qualquer mudança. Nada muda sem a tua aprovação expressa.\n\nWivolta · WhatsApp 932 624 827"
      });
      customerEmailSent = customer.ok;
    }
    return json(res, 200, {
      ok: true, saved: true, requestId,
      internalEmailSent: notice.ok, customerEmailSent,
      notification: notice.ok ? "accepted" : (notice.configured ? "failed" : "not_configured"),
      // Diagnóstico interno sem segredos (provider/status/código).
      notificationDetail: notice.ok
        ? { provider: notice.provider || null }
        : { provider: notice.provider || null, status: notice.status || null, code: notice.code || null,
            brevo: notice.brevo || null, resend: notice.resend || null }
    });
  } catch (error) {
    console.error("Wivolta adhesion endpoint error", clean(error?.message, 160));
    return json(res, 500, { saved: false, error: "Erro ao registar o pedido. Tenta outra vez ou fala connosco no WhatsApp 932 624 827." });
  }
}
