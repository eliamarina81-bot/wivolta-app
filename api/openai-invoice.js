function getOutputText(data) {
  if (typeof data?.output_text === "string") return data.output_text.trim();
  return (data?.output || []).flatMap(item => item?.content || [])
    .filter(part => part?.type === "output_text" && typeof part.text === "string")
    .map(part => part.text).join("\n").trim();
}
function parseJson(text) {
  const clean = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try { return JSON.parse(clean); } catch {}
  const start = clean.indexOf("{"), end = clean.lastIndexOf("}");
  if (start >= 0 && end > start) { try { return JSON.parse(clean.slice(start, end + 1)); } catch {} }
  return null;
}
export default async function handler(req, res) {
  if (req.method === "GET") {
    const enabled = process.env.OPENAI_API_ENABLED === "true" && Boolean(process.env.OPENAI_API_KEY);
    return res.status(200).json({ enabled, provider: "openai" });
  }
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "Método não permitido." }); }
  if (process.env.OPENAI_API_ENABLED !== "true") return res.status(503).json({ error: "A IA OpenAI ainda não está ativada neste ambiente de testes." });
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "Falta configurar OPENAI_API_KEY neste ambiente." });
  try {
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const images = Array.isArray(body?.images) ? body.images.slice(0, 3) : [];
    if (!text && !images.length) return res.status(400).json({ error: "Não foi recebido texto nem imagem da fatura." });
    if (text.length > 14000) return res.status(413).json({ error: "Texto demasiado extenso para análise." });
    const content = [{ type: "input_text", text: "Analisa esta fatura de eletricidade e/ou gás em Portugal. Extrai apenas informação explicitamente visível; não inventes, não estimes e não faças conversões. Não somes leituras de contador nem linhas repetidas em tarifas de acesso, impostos ou resumos. Em faturas Galp, conta os consumos da secção Comercialização uma única vez. Distingue kWh, kVA, euros, €/kWh e €/dia. Os preços devem ser os preços unitários de comercialização, não tarifas de acesso à rede. Regista separadamente preços simples, fora de vazio, vazio, cheias, ponta e gás. Regista separadamente os termos fixos diários de eletricidade e gás. Indica se os preços incluem IVA apenas quando a fatura o disser claramente. Extrai datas de início e fim do período faturado e total da fatura. Só preenche consumo_anual_* se a fatura identificar claramente um total dos últimos 12 meses/ano; nunca anualizes o consumo de um período de faturação curto. Só preenche fim_desconto ou fim_fidelizacao se existir uma data explícita; em fidelizacao_condicoes descreve brevemente as condições visíveis, sem concluir que não existe fidelização quando não está indicada. Se o gás estiver em m³, deixa gas vazio e assinala que não converteste. Não devolvas nome, morada, NIF, CPE, CUI, telefone ou email. Devolve APENAS JSON com as chaves fornecedor,potencia,tarifa,simples,fora,vazio,cheias,ponta,gas,preco_energia,preco_simples,preco_fora_vazio,preco_vazio,preco_cheias,preco_ponta,preco_gas_kwh,termo_fixo_dia,termo_fixo_gas_dia,periodo_fatura,periodo_inicio,periodo_fim,total_fatura,iva_incluido,fim_desconto,fim_fidelizacao,fidelizacao_condicoes,consumo_anual_simples,consumo_anual_fora,consumo_anual_vazio,consumo_anual_cheias,consumo_anual_ponta,consumo_anual_gas,confianca (alta|media|baixa),observacoes. Usa sempre strings; deixa vazio quando incerto. Para iva_incluido usa apenas sim, nao ou vazio. Para datas usa AAAA-MM-DD apenas se inequívocas.\\n\\nTexto extraído localmente:\\n" + text }];
    for (const image of images) {
      if (typeof image !== "string" || !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(image)) continue;
      if (image.length > 1300000) return res.status(413).json({ error: "Uma página da fatura ficou demasiado grande. Reduza a resolução." });
      content.push({ type: "input_image", image_url: image, detail: "high" });
    }
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey },
      body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-4.1-mini", instructions: "És um extrator técnico de faturas de eletricidade e gás em Portugal. Nunca inventes nem calcules consumos. Se houver ambiguidade deixa o campo vazio e explica em observacoes. Nunca incluas nome, morada, NIF, CPE, CUI, telefone ou email.", input: [{ role: "user", content }], max_output_tokens: 1400, store: false })
    });
    const raw = await response.text(); let data = {}; try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (!response.ok) {
      console.error("OpenAI invoice error", response.status, String(data?.error?.message || "").slice(0, 250));
      const code = String(data?.error?.code || data?.error?.type || "");
      const message = String(data?.error?.message || "");
      if (code === "insufficient_quota" || /insufficient_quota|quota.*exceeded|billing.*hard limit/i.test(code + " " + message)) {
        return res.status(429).json({ code: "OPENAI_QUOTA_EXCEEDED", error: "A conta/projeto OpenAI está sem saldo disponível ou atingiu o limite de faturação. Verifique Billing e os limites do projeto na plataforma OpenAI. A leitura local continua disponível." });
      }
      if (code === "rate_limit_exceeded" || (response.status === 429 && !code)) {
        return res.status(429).json({ code: "OPENAI_RATE_LIMIT", error: "A OpenAI está a limitar temporariamente os pedidos (rate limit). Aguarde um pouco e tente novamente. Isto não confirma falta de saldo." });
      }
      if (response.status === 401) return res.status(503).json({ code: "OPENAI_KEY_INVALID", error: "A chave OpenAI configurada neste ambiente é inválida ou foi revogada." });
      if (response.status === 403) return res.status(503).json({ code: "OPENAI_PROJECT_PERMISSION", error: "O projeto OpenAI não tem autorização para usar este modelo ou endpoint. Verifique as permissões do projeto." });
      return res.status(502).json({ code: "OPENAI_UPSTREAM_ERROR", error: "A OpenAI devolveu um erro de serviço. Consulte os campos extraídos localmente e tente mais tarde." });
    }
    const extracted = parseJson(getOutputText(data));
    if (!extracted || typeof extracted !== "object" || Array.isArray(extracted)) return res.status(502).json({ error: "A IA devolveu um formato inválido. Confirme os campos manualmente." });
    const allowed = ["fornecedor","potencia","tarifa","simples","fora","vazio","cheias","ponta","gas","preco_energia","preco_simples","preco_fora_vazio","preco_vazio","preco_cheias","preco_ponta","preco_gas_kwh","termo_fixo_dia","termo_fixo_gas_dia","periodo_fatura","periodo_inicio","periodo_fim","total_fatura","iva_incluido","fim_desconto","fim_fidelizacao","fidelizacao_condicoes","consumo_anual_simples","consumo_anual_fora","consumo_anual_vazio","consumo_anual_cheias","consumo_anual_ponta","consumo_anual_gas","confianca","observacoes"];
    const result = {};
    for (const key of allowed) result[key] = typeof extracted[key] === "string" ? extracted[key].slice(0, 300) : "";
    return res.status(200).json({ extracted: result, mode: images.length ? "vision" : "text", provider: "openai" });
  } catch (error) {
    console.error("OpenAI invoice error", String(error?.message || error).slice(0, 180));
    return res.status(500).json({ error: "Erro interno ao analisar a fatura." });
  }
}
