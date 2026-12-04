function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Credenciais de servidor Supabase em falta no ambiente.");
  return { url: url.replace(/\\/$/, ""), serviceKey };
}
async function saveConsent(consent, state = "aceite") {
  const { url, serviceKey } = getSupabaseConfig();
  const now = new Date().toISOString();
  const row = {
    submission_id: consent.submission_id,
    finalidade: "extracao_dados_fatura_ia",
    versao_texto: "v1.0",
    texto_apresentado: "Autorizo o envio desta fatura (PDF ou imagem), incluindo o texto extraído e as imagens necessárias, para análise automatizada por IA através da OpenRouter, com a finalidade exclusiva de extrair os dados do contrato e apoiar o cálculo de alternativas tarifárias. Compreendo que o documento pode conter dados pessoais e que posso continuar pela introdução manual sem enviar a fatura para a IA.",
    estado: state,
    aceite_em: consent.timestamp_iso || now,
    revogado_em: state === "revogado" ? now : null,
    origem: "web_upload"
  };
  const response = await fetch(url + "/rest/v1/consentimentos_fatura?on_conflict=submission_id", {
    method: "POST",
    headers: { "Content-Type": "application/json", "apikey": serviceKey, "Authorization": "Bearer " + serviceKey, "Prefer": "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row)
  });
  if (!response.ok) throw new Error("Falha ao guardar consentimento no registo persistente (HTTP " + response.status + ").");
}
async function revokeConsent(submissionId) {
  const { url, serviceKey } = getSupabaseConfig();
  const response = await fetch(url + "/rest/v1/consentimentos_fatura?submission_id=eq." + encodeURIComponent(submissionId) + "&estado=eq.aceite", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "apikey": serviceKey, "Authorization": "Bearer " + serviceKey, "Prefer": "return=minimal" },
    body: JSON.stringify({ estado: "revogado", revogado_em: new Date().toISOString() })
  });
  if (!response.ok) throw new Error("Falha ao registar revogação do consentimento (HTTP " + response.status + ").");
}
function getMessageText(message) {
  if (typeof message?.content === "string") return message.content.trim();
  if (Array.isArray(message?.content)) return message.content.filter(p => p?.type === "text" && typeof p.text === "string").map(p => p.text).join("\n").trim();
  return "";
}
function parseJson(text) {
  const clean = String(text || "").trim().replace(/^\x60\x60\x60(?:json)?\s*/i, "").replace(/\s*\x60\x60\x60$/, "").trim();
  try { return JSON.parse(clean); } catch {}
  const start = clean.indexOf("{"), end = clean.lastIndexOf("}");
  if (start >= 0 && end > start) { try { return JSON.parse(clean.slice(start, end + 1)); } catch {} }
  return null;
}
export default async function handler(req, res) {
  if (req.method === "GET") return res.status(200).json({ enabled: Boolean(process.env.OPENROUTER_API_KEY), provider: "openrouter", mode: "free" });
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "Método não permitido." }); }
  try {
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    if (body?.action === "revoke") {\n      const submissionId = typeof body?.submission_id === "string" ? body.submission_id.trim() : "";\n      if (!submissionId) return res.status(400).json({ error: "Identificador da submissão em falta." });\n      await revokeConsent(submissionId);\n      return res.status(200).json({ revoked: true, submission_id: submissionId });\n    }\n    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return res.status(503).json({ error: "A análise inteligente de faturas não está configurada neste ambiente." });
    const consent = body?.consent;
    const consentPurpose = "extrair os dados do contrato e apoiar o cálculo de alternativas tarifárias";
    const consentAt = typeof consent?.timestamp_iso === "string" ? Date.parse(consent.timestamp_iso) : NaN;
    if (consent?.accepted !== true || consent?.version !== "v1.0" || consent?.purpose !== consentPurpose || !Number.isFinite(consentAt) || consentAt > Date.now() + 60000 || Date.now() - consentAt > 30 * 60 * 1000 || typeof consent?.submission_id !== "string" || !consent.submission_id.trim()) {
      return res.status(403).json({ error: "É necessária autorização explícita, válida e associada a esta fatura antes do envio para análise IA." });
    }
    // Registo mínimo de auditoria: não inclui nome, morada, NIF, CPE/CUI nem o ficheiro.
    console.info("Wivolta invoice AI consent accepted", JSON.stringify({ timestamp_iso: consent.timestamp_iso, version: consent.version, purpose: consent.purpose, submission_id: consent.submission_id }));
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const suppliedImages = Array.isArray(body?.images) ? body.images.slice(0, 3) : [];
    const images = [];
    for (const image of suppliedImages) {
      if (typeof image !== "string" || !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(image)) continue;
      if (image.length > 1300000) return res.status(413).json({ error: "Uma página da fatura ficou demasiado grande. Reduza a resolução." });
      images.push(image);
    }
    if (!text && !images.length) return res.status(400).json({ error: "Não foi recebido texto nem imagem válida da fatura." });
    if (text.length > 14000) return res.status(413).json({ error: "Texto demasiado extenso para análise." });
    const instruction = "Analisa esta fatura de eletricidade e/ou gás em Portugal. Extrai apenas informação explicitamente visível; não inventes, não estimes e não faças conversões. Não somes leituras de contador nem linhas repetidas em tarifas de acesso, impostos ou resumos. Em faturas Galp, conta os consumos da secção Comercialização uma única vez. Distingue kWh, kVA, euros, €/kWh e €/dia. Os preços devem ser os preços unitários de comercialização, não tarifas de acesso à rede. Regista separadamente preços simples, fora de vazio, vazio, cheias, ponta e gás. Regista separadamente os termos fixos diários de eletricidade e gás. Indica se os preços incluem IVA apenas quando a fatura o disser claramente. Extrai datas de início e fim do período faturado e total da fatura. Só preenche consumo_anual_* se a fatura identificar claramente um total dos últimos 12 meses/ano; nunca anualizes o consumo de um período de faturação curto. Só preenche fim_desconto ou fim_fidelizacao se existir uma data explícita; em fidelizacao_condicoes descreve brevemente as condições visíveis, sem concluir que não existe fidelização quando não está indicada. Se o gás estiver em m³, deixa gas vazio e assinala que não converteste. Não devolvas nome, morada, NIF, CPE, CUI, telefone ou email. Devolve APENAS JSON com as chaves fornecedor,potencia,tarifa,simples,fora,vazio,cheias,ponta,gas,preco_energia,preco_simples,preco_fora_vazio,preco_vazio,preco_cheias,preco_ponta,preco_gas_kwh,termo_fixo_dia,termo_fixo_gas_dia,periodo_fatura,periodo_inicio,periodo_fim,total_fatura,iva_incluido,fim_desconto,fim_fidelizacao,fidelizacao_condicoes,consumo_anual_simples,consumo_anual_fora,consumo_anual_vazio,consumo_anual_cheias,consumo_anual_ponta,consumo_anual_gas,confianca (alta|media|baixa),observacoes. Usa sempre strings; deixa vazio quando incerto. Para iva_incluido usa apenas sim, nao ou vazio. Para datas usa AAAA-MM-DD apenas se inequívocas.\n\nTexto extraído localmente:\n" + text;
    const content = [{ type: "text", text: instruction }];
    for (const image of images) content.push({ type: "image_url", image_url: { url: image, detail: "high" } });
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey, "HTTP-Referer": "https://wivolta.vercel.app", "X-Title": "Wivolta invoice extraction" },
      body: JSON.stringify({ model: "openrouter/free", messages: [{ role: "system", content: "És um extrator técnico de faturas de eletricidade e gás em Portugal. Nunca inventes nem calcules consumos. Se houver ambiguidade deixa o campo vazio e explica em observacoes. Nunca incluas dados pessoais do titular." }, { role: "user", content }], temperature: 0.1, max_tokens: 1800 })
    });
    const raw = await response.text(); let data = {}; try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (!response.ok) {
      console.error("OpenRouter invoice error", response.status, String(data?.error?.message || "").slice(0, 220));
      if (response.status === 429) return res.status(429).json({ error: "O limite gratuito foi atingido ou os modelos gratuitos estão temporariamente ocupados. A leitura local continua disponível." });
      return res.status(502).json({ error: "O serviço gratuito de IA não conseguiu analisar a fatura. Confirme os campos pela leitura local e tente mais tarde." });
    }
    const extracted = parseJson(getMessageText(data?.choices?.[0]?.message));
    if (!extracted || typeof extracted !== "object" || Array.isArray(extracted)) return res.status(502).json({ error: "A IA devolveu um formato inválido. Confirme os campos manualmente." });
    const allowed = ["fornecedor","potencia","tarifa","simples","fora","vazio","cheias","ponta","gas","preco_energia","preco_simples","preco_fora_vazio","preco_vazio","preco_cheias","preco_ponta","preco_gas_kwh","termo_fixo_dia","termo_fixo_gas_dia","periodo_fatura","periodo_inicio","periodo_fim","total_fatura","iva_incluido","fim_desconto","fim_fidelizacao","fidelizacao_condicoes","consumo_anual_simples","consumo_anual_fora","consumo_anual_vazio","consumo_anual_cheias","consumo_anual_ponta","consumo_anual_gas","confianca","observacoes"];
    const result = {};
    for (const key of allowed) result[key] = typeof extracted[key] === "string" ? extracted[key].slice(0, 300) : "";
    return res.status(200).json({ extracted: result, mode: images.length ? "vision" : "text", provider: "openrouter", model: data?.model || "openrouter/free" });
  } catch (error) {
    console.error("Wivolta invoice AI error", String(error?.message || error).slice(0, 180));
    return res.status(500).json({ error: "Erro interno ao analisar a fatura." });
  }
}
