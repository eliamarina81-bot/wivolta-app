function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Credenciais de servidor Supabase em falta no ambiente.");
  return { url: url.replace(/\/+$/, ""), serviceKey };
}
async function saveConsent(consent, state = "aceite") {
  const { url, serviceKey } = getSupabaseConfig();
  const now = new Date().toISOString();
  const row = {
    submission_id: consent.submission_id,
    finalidade: "extracao_dados_fatura_ia",
    versao_texto: "2026-12-10-v4",
    texto_apresentado: "Aceito que a Wivolta envie texto extraído e anonimizado e imagens das páginas da fatura com bandas de identificação e linhas pessoais detetadas ocultadas a um serviço externo de IA para identificar consumos, preços e condições e preparar a comparação. A ocultação automática pode não detetar todos os dados pessoais.",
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
  const content = message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) return content.map(part => {
    if (typeof part === "string") return part;
    if (typeof part?.text === "string") return part.text;
    if (typeof part?.content === "string") return part.content;
    return "";
  }).filter(Boolean).join("\n").trim();
  if (content && typeof content === "object") {
    if (typeof content.text === "string") return content.text.trim();
    if (typeof content.content === "string") return content.content.trim();
    if (content.json && typeof content.json === "object") return JSON.stringify(content.json);
    return JSON.stringify(content);
  }
  return "";
}
function parseJson(text) {
  const clean = String(text || "").trim()
    .replace(/^\x60\x60\x60(?:json)?\s*/i, "")
    .replace(/\s*\x60\x60\x60$/i, "").trim();
  try { return JSON.parse(clean); } catch {}
  // Aceita texto introdutório/epílogo do modelo, mas só valida um objeto JSON completo.
  const start = clean.indexOf("{");
  if (start < 0) return null;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') quoted = false;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try { return JSON.parse(clean.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}
export default async function handler(req, res) {
  if (req.method === "GET") { const configured = Boolean(process.env.OPENROUTER_API_KEY && (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) && process.env.SUPABASE_SERVICE_ROLE_KEY); return res.status(200).json({ enabled: configured, provider: "openrouter", mode: "free" }); }
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "Método não permitido." }); }
  try {
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    if (body?.action === "revoke") {
      const submissionId = typeof body?.submission_id === "string" ? body.submission_id.trim() : "";
      if (!submissionId) return res.status(400).json({ error: "Identificador da submissão em falta." });
      await revokeConsent(submissionId);
      return res.status(200).json({ revoked: true, submission_id: submissionId });
    }
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return res.status(503).json({ error: "A análise inteligente de faturas não está configurada neste ambiente." });
    const consent = body?.consent;
    const consentPurpose = "enviar texto extraído e anonimizado e imagens das páginas da fatura com bandas de identificação e linhas pessoais detetadas ocultadas a um serviço externo de IA para identificar consumos, preços e condições e preparar a comparação";
    const consentAt = typeof consent?.timestamp_iso === "string" ? Date.parse(consent.timestamp_iso) : NaN;
    if (consent?.accepted !== true || consent?.version !== "2026-12-10-v4" || consent?.purpose !== consentPurpose || !Number.isFinite(consentAt) || consentAt > Date.now() + 60000 || Date.now() - consentAt > 30 * 60 * 1000 || typeof consent?.submission_id !== "string" || !consent.submission_id.trim()) {
      return res.status(403).json({ error: "É necessária autorização explícita, válida e associada a esta fatura antes do envio para análise IA." });
    }
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const suppliedImages = Array.isArray(body?.images) ? body.images : [];
    if (suppliedImages.length > 12) return res.status(413).json({ error: "Foram enviadas demasiadas páginas para análise visual." });
    const images = [];
    let imageBytes = 0;
    for (const image of suppliedImages) {
      if (typeof image !== "string" || !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(image)) return res.status(400).json({ error: "Formato de imagem inválido." });
      if (image.length > 1500000) return res.status(413).json({ error: "Uma página da fatura ficou demasiado grande. Reduza a resolução." });
      imageBytes += image.length;
      images.push(image);
    }
    if (imageBytes > 8000000) return res.status(413).json({ error: "As páginas da fatura excedem o limite de envio. Reduza a resolução." });
    if (!text && !images.length) return res.status(400).json({ error: "Não foi recebido texto nem imagem válida da fatura." });
    if (text.length > 40000) return res.status(413).json({ error: "Texto demasiado extenso para análise." });
    // Registar antes de enviar qualquer conteúdo à OpenRouter. Se falhar, a IA não recebe a fatura.
    await saveConsent(consent, "aceite");
    const instruction = "Analisa o texto extraído e anonimizado e, quando existirem, as imagens das páginas da fatura já rasterizadas e parcialmente ocultadas no dispositivo. Usa as imagens para confirmar tabelas, colunas, cabeçalhos, linhas partidas e valores que o OCR textual possa ter trocado. As imagens podem ainda conter dados pessoais não detetados; não reproduzas nem devolvas quaisquer identificadores. Se texto e imagem divergirem, privilegia a evidência visual legível, regista a divergência em observacoes e deixa os campos operacionais incertos vazios. O texto pode conter marcadores QUEBRA DE PÁGINA: trata cada página como parte do mesmo documento, sem assumir que a página 1 contém todos os dados. Atua como leitor documental: percorre cabeçalhos, tabelas, colunas, notas de rodapé, resumos e discriminação por energia. Reconstrói linhas partidas pelo OCR usando as linhas imediatamente adjacentes, mas nunca associes uma quantidade a um preço ou período sem evidência textual suficiente. Extrai apenas informação explicitamente visível; não inventes, não estimes e não faças conversões. Não somes leituras de contador nem linhas repetidas em tarifas de acesso, impostos ou resumos. Em faturas Goldenergy, identifica a primeira página como resumo: distingue Valor a Pagar no Período (a fatura atual) de Valor Total a Pagar (pode incluir documentos pendentes de meses anteriores); preenche total_fatura com o valor da fatura atual/período, nunca com saldo acumulado de dívidas anteriores. Usa as páginas de detalhe de eletricidade e gás para extrair cada energia separadamente. Nas tabelas de leituras, lê cada linha por período horário (Vazio, Ponta, Cheia) e distingue leitura anterior, leitura atual, consumo medido e consumo estimado; o consumo faturado de cada período deve ser retirado das linhas de faturação/comercialização, não somado às leituras do contador. Se existirem leituras reais e estimadas, não as confundas. Nas linhas de faturação Goldenergy, separa Comercialização de Acesso às Redes: não dupliques consumo/preços somando ambas as linhas e não uses a linha de acesso às redes como preço de comercialização. Se houver desconto/campanha, regista apenas o preço unitário final explicitamente apresentado e descreve o desconto em observacoes; não calcules preços líquidos por inferência. Em faturas Galp, conta os consumos da secção Comercialização uma única vez. Distingue kWh, kVA, euros, €/kWh e €/dia. fornecedor_evidencia deve conter um excerto literal curto onde o nome do fornecedor esteja visível (sem dados pessoais); se não houver prova, vazio. Além dos campos-resumo, devolve linhas_classificadas: uma entrada por cada linha relevante da fatura, com servico (eletricidade|gas|partilhado|incerto), periodo_inicio e periodo_fim (AAAA-MM-DD ou vazio), tipo (consumo, leitura_contador, desconto, acerto, imposto, termo_fixo, servico, subtotal, total_fatura, explicacao ou incerto), descricao_curta, quantidade, unidade (kWh, m3, kVA, EUR, EUR_kWh, EUR_dia, percentagem ou vazio), periodo (simples, fora, vazio, ponta, cheias, gas ou vazio), valor_unitario, valor_total, valor_desconto, base_calculo_eur, taxa_iva, evidencia (excerto curto literal sem dados pessoais), confianca (alta, media ou baixa), incluir_no_consumo (sim ou nao) e relacionado_com (referência curta a outra linha quando uma explica a outra). Não inventes números. Uma linha explicativa não é uma segunda cobrança. Não classifiques valores-base positivos de fórmulas percentuais como descontos; usa apenas o montante negativo realmente impresso. Uma linha de energia com kWh e montante negativo pode conter consumo faturado e desconto ao mesmo tempo: conserva a quantidade no consumo e regista o desconto separadamente. Linhas de acerto de períodos anteriores ficam fora do consumo atual. Se não for possível distinguir, tipo incerto, confianca baixa e incluir_no_consumo nao. Extrai cada desconto/campanha como uma entrada separada com descricao, valor_eur (inclui sinal negativo quando impresso), base_iva se explícita e certeza; não transformes descontos em consumos nem calcules valores ausentes. Extrai também cada parcela de IVA como entrada separada com taxa_percentagem, base_tributavel_eur e valor_iva_eur, apenas quando impressos. Não deduzas uma taxa nem distribuas impostos por estimativa. Regista separadamente preços simples, fora de vazio, vazio, cheias, ponta e gás. Regista separadamente os termos fixos diários de eletricidade e gás. No gás, extrai gas_m3 apenas quando o volume faturado/consumido em m³ estiver explicitamente identificado; não calcules diferenças entre leituras do contador. Extrai gas_pcs_kwh_m3 apenas quando o fator PCS ou fator de conversão estiver impresso de forma explícita. Mantém gas (kWh faturados), gas_m3 (m³), gas_pcs_kwh_m3 (kWh/m³) e gas_escalao como campos independentes; nunca derives um a partir de outro. Indica se os preços incluem IVA apenas quando a fatura o disser claramente. Extrai datas de início e fim do período faturado. Só preenche consumo_anual_* se a fatura identificar claramente um total dos últimos 12 meses/ano; nunca anualizes um período curto. Só preenche fim_desconto ou fim_fidelizacao se existir uma data explícita; em fidelizacao_condicoes descreve brevemente as condições visíveis, sem concluir que não existe fidelização quando não está indicada. TRATAMENTO ESPECÍFICO DO GÁS: procura primeiro a secção intitulada Gás Natural/Gás e as respetivas linhas de faturação. Preenche gas apenas com o consumo de gás faturado em kWh no período atual, quando esse valor estiver explicitamente impresso. Dá prioridade a rótulos como Consumo faturado, Energia faturada, Quantidade faturada ou Total de consumo do período. Não confundas m³ do contador com kWh faturados; não confundas leituras inicial/final com consumo; não somes linhas de Comercialização e Acesso às Redes; não somes novamente subtotais/resumos; não incluas ajustes negativos de períodos anteriores no consumo atual. Se houver várias linhas de gás por escalão, soma apenas quantidades de energia faturadas em kWh do período atual, uma única vez, excluindo acertos de períodos anteriores. Se a fatura só mostrar m³ e fator de conversão, não calcules por conta própria: deixa gas vazio e explica que falta confirmar o kWh faturado. Extrai também preco_gas_kwh e termo_fixo_gas_dia apenas quando estiverem explicitamente indicados na secção de gás; não uses preços de acesso às redes como preço de comercialização. Não devolvas nome, morada, NIF, CPE, CUI, telefone ou email. Devolve APENAS JSON com as chaves fornecedor,fornecedor_evidencia,potencia,tarifa,simples,fora,vazio,cheias,ponta,gas,gas_m3,gas_pcs_kwh_m3,gas_escalao,descontos,iva_detalhe,linhas_classificadas,preco_energia,preco_simples,preco_fora_vazio,preco_vazio,preco_cheias,preco_ponta,preco_gas_kwh,termo_fixo_dia,termo_fixo_gas_dia,periodo_fatura,periodo_inicio,periodo_fim,total_fatura,iva_incluido,fim_desconto,fim_fidelizacao,fidelizacao_condicoes,consumo_anual_simples,consumo_anual_fora,consumo_anual_vazio,consumo_anual_cheias,consumo_anual_ponta,consumo_anual_gas,confianca (alta|media|baixa),observacoes. Todos os campos escalares são strings e ficam vazios quando incertos. descontos e iva_detalhe são arrays de objetos; usa [] quando não existirem ou não forem legíveis. Em descontos, valor_eur conserva o sinal impresso. Em iva_detalhe, cada taxa tem a sua própria base e valor, sem agregar taxas diferentes. Para iva_incluido usa apenas sim, nao ou vazio. Para datas usa AAAA-MM-DD apenas se inequívocas.\\n\\nTexto extraído localmente:\\n" + text;
    const content = [{ type: "text", text: instruction }, ...images.map(url => ({ type: "image_url", image_url: { url } }))];

    const endpoint = "https://openrouter.ai/api/v1/chat/completions";
    const systemPrompt = "És um auditor documental especializado em faturas portuguesas de eletricidade e gás. Recebes texto OCR anonimizado e, quando disponíveis, imagens de páginas parcialmente ocultadas. Usa as imagens para validar a ordem das colunas, as linhas de faturação e os números duvidosos; nunca reproduzas dados pessoais visíveis. Se as fontes divergirem, assinala a divergência e não inventes. O texto pode estar repartido por páginas e ter colunas desalinhadas. Faz uma leitura completa e sistemática: identifica secções, períodos, linhas de comercialização, leituras, estimativas, acertos, impostos, descontos, subtotais e totais. Distingue sempre quantidade faturada de leitura do contador e de quantidade usada apenas para calcular um imposto. Não somes linhas de acesso às redes com comercialização, nem subtotais com linhas que já os compõem. Reconcilia os totais do resumo com a soma das linhas detalhadas; compara os totais do resumo com a soma das linhas detalhadas; quando divergirem, não escolhas um valor: regista a divergência em observacoes e classifica as linhas relevantes. Valores de períodos anteriores ficam fora do consumo atual. Não inventes, não faças conversões nem anualizes. Se faltar evidência, deixa o campo vazio e explica. Nunca devolvas dados pessoais do titular.";
    const schemaKeys = ["fornecedor","fornecedor_evidencia","potencia","tarifa","simples","fora","vazio","cheias","ponta","gas","gas_m3","gas_pcs_kwh_m3","gas_escalao","descontos","iva_detalhe","linhas_classificadas","preco_energia","preco_simples","preco_fora_vazio","preco_vazio","preco_cheias","preco_ponta","preco_gas_kwh","termo_fixo_dia","termo_fixo_gas_dia","periodo_fatura","periodo_inicio","periodo_fim","total_fatura","iva_incluido","fim_desconto","fim_fidelizacao","fidelizacao_condicoes","consumo_anual_simples","consumo_anual_fora","consumo_anual_vazio","consumo_anual_cheias","consumo_anual_ponta","consumo_anual_gas","confianca","observacoes"];
    const schema = { type: "object", properties: Object.fromEntries(schemaKeys.map(key => [key, key === "descontos" || key === "iva_detalhe" || key === "linhas_classificadas" ? { type: "array", items: { type: "object", additionalProperties: true } } : { type: "string" }])), required: schemaKeys, additionalProperties: false };
    const baseMessages = [{ role: "system", content: systemPrompt }, { role: "user", content }];
    const requestModel = async (messages, repair = false, previousOutput = "", timeoutMs = 22000) => {
      const payload = { model: "nvidia/nemotron-3.5-super-vl:free", messages, temperature: 0.1, max_tokens: 7000, chat_template_kwargs: { enable_thinking: false } };
      // O modelo gratuito de visão escolhido explicitamente não anuncia suporte consistente a JSON Schema.
      // A instrução pede JSON estrito e a resposta é validada pelo parser antes de ser aceite.
      if (repair) {
        // O router gratuito pode encaminhar para modelos sem suporte a JSON Schema; no único retry usamos JSON simples.
        payload.messages = [...messages,
          { role: "assistant", content: previousOutput || "A resposta anterior falhou ou não respeitou o contrato de saída." },
          { role: "user", content: "Faz uma única tentativa de reparação. Devolve APENAS um objeto JSON válido e completo, sem markdown nem texto extra. Cumpre o JSON Schema enviado, mantém todas as chaves obrigatórias como strings e não inventes valores. Se o formato estruturado não for suportado, devolve JSON simples com as mesmas chaves." }];
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      let result;
      try {
        result = await fetch(endpoint, { method: "POST", signal: controller.signal,
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey, "HTTP-Referer": "https://wivolta.vercel.app", "X-Title": "Wivolta invoice extraction" },
          body: JSON.stringify(payload) });
      } finally { clearTimeout(timeout); }
      const rawBody = await result.text();
      let parsedBody = {}; try { parsedBody = rawBody ? JSON.parse(rawBody) : {}; } catch {}
      return { response: result, data: parsedBody, rawBody };
    };
    let { response, data, rawBody } = await requestModel(baseMessages);
    let lastMessage = data?.choices?.[0]?.message;
    let extracted = response.ok ? parseJson(getMessageText(lastMessage)) : null;
    // Se o modelo responder mas quebrar o JSON, faz uma única reparação curta.
    // Não repete erros HTTP nem limites do fornecedor: nesses casos a leitura local mantém-se.
    if (response.ok && (!extracted || typeof extracted !== "object" || Array.isArray(extracted))) {
      const repair = await requestModel(baseMessages, true, getMessageText(lastMessage), 12000);
      response = repair.response;
      data = repair.data;
      rawBody = repair.rawBody;
      lastMessage = data?.choices?.[0]?.message;
      extracted = response.ok ? parseJson(getMessageText(lastMessage)) : null;
    }
    if (!response.ok) {
      console.error("OpenRouter invoice error", response.status, String(data?.error?.message || "").slice(0, 220));
      if (response.status === 429) return res.status(429).json({ error: "O limite gratuito foi atingido ou os modelos gratuitos estão temporariamente ocupados. A leitura local continua disponível." });
      return res.status(502).json({ error: "O serviço gratuito de IA não conseguiu devolver uma resposta válida. Confirme os campos pela leitura local e tente mais tarde.", diagnostic: { providerStatus: response.status } });
    }
    if (!extracted || typeof extracted !== "object" || Array.isArray(extracted)) {
      console.error("OpenRouter invoice invalid structured response", JSON.stringify({ status: response.status, model: data?.model || null, finishReason: data?.choices?.[0]?.finish_reason || null, messageKeys: Object.keys(lastMessage || {}), contentType: typeof lastMessage?.content, contentLength: typeof lastMessage?.content === "string" ? lastMessage.content.length : Array.isArray(lastMessage?.content) ? lastMessage.content.length : 0, refusal: Boolean(lastMessage?.refusal), providerError: String(data?.error?.message || "").slice(0, 160) }));
      return res.status(502).json({ error: "A IA não conseguiu devolver dados num formato válido. Confirme os campos manualmente." });
    }
    const allowed = ["fornecedor","fornecedor_evidencia","potencia","tarifa","simples","fora","vazio","cheias","ponta","gas","gas_m3","gas_pcs_kwh_m3","gas_escalao","descontos","iva_detalhe","linhas_classificadas","preco_energia","preco_simples","preco_fora_vazio","preco_vazio","preco_cheias","preco_ponta","preco_gas_kwh","termo_fixo_dia","termo_fixo_gas_dia","periodo_fatura","periodo_inicio","periodo_fim","total_fatura","iva_incluido","fim_desconto","fim_fidelizacao","fidelizacao_condicoes","consumo_anual_simples","consumo_anual_fora","consumo_anual_vazio","consumo_anual_cheias","consumo_anual_ponta","consumo_anual_gas","confianca","observacoes"];
    const result = {};
    for (const key of allowed) {
      if (key === "descontos" || key === "iva_detalhe" || key === "linhas_classificadas") {
        result[key] = Array.isArray(extracted[key]) ? extracted[key].slice(0, 30).filter(item => item && typeof item === "object").map(item => Object.fromEntries(Object.entries(item).filter(([k,v]) => typeof k === "string" && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")))) : [];
      } else result[key] = typeof extracted[key] === "string" ? extracted[key].slice(0, 300) : "";
    }
    // A confiança baixa nunca pode preencher campos operacionais: devolve-os vazios para revisão manual.
    if (result.confianca.toLowerCase() === "baixa") {
      for (const key of ["potencia","tarifa","simples","fora","vazio","cheias","ponta","gas","gas_m3","gas_pcs_kwh_m3","gas_escalao","total_fatura"]) result[key] = "";
    }
    const normalizeForMatch = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const supplierToken = normalizeForMatch(result.fornecedor);
    const invoiceToken = normalizeForMatch(text);
    const supplierEvidenceToken = normalizeForMatch(result.fornecedor_evidencia);
    // A validação textual não pode apagar uma identificação visual legítima.
    // Aceita o fornecedor apenas se o nome estiver no OCR textual ou na evidência literal
    // devolvida pelo modelo a partir da imagem; sem nenhuma das duas provas, fica vazio.
    const supplierInText = Boolean(supplierToken && invoiceToken.includes(supplierToken));
    const supplierInVisualEvidence = Boolean(supplierToken && supplierEvidenceToken && supplierEvidenceToken.includes(supplierToken));
    if (!supplierToken || supplierToken.length < 4 || (!supplierInText && !supplierInVisualEvidence)) {
      result.fornecedor = "";
      result.fornecedor_evidencia = "";
    }
    return res.status(200).json({ extracted: result, provider: "openrouter", model: data?.model || null, mode: images.length ? "vision" : "text" });
  } catch (error) {
    console.error("Wivolta invoice AI error", String(error?.message || error).slice(0, 180));
    if (error?.name === "AbortError") return res.status(504).json({ error: "A análise demorou demasiado tempo. Pode tentar novamente ou preencher os campos manualmente." });
    return res.status(500).json({ error: "Não foi possível completar a análise. A leitura local continua disponível." });
  }
}
