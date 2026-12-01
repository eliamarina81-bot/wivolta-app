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
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Método não permitido." }); }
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
    const content = [{ type: "input_text", text: "Lê esta fatura de energia em Portugal. Extrai apenas dados visíveis. Não adivinhes, não somes leituras de contador nem repetições em tarifas de acesso/impostos. Em faturas Galp, conta os kWh da secção Comercialização uma única vez. Não confundas kWh com kVA, euros, dias ou leituras. Se só houver gás em m³, deixa gas vazio e assinala que não converteste. Não devolvas dados pessoais. Devolve APENAS JSON com as chaves fornecedor,potencia,tarifa (simples|bi-horário|tri-horário|por confirmar),simples,fora,vazio,cheias,ponta,gas,preco_energia,termo_fixo_dia,periodo_fatura,confianca (alta|media|baixa),observacoes. Usa strings; deixa vazio quando incerto.\n\nTexto extraído localmente:\n" + text }];
    for (const image of images) {
      if (typeof image !== "string" || !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(image)) continue;
      if (image.length > 1300000) return res.status(413).json({ error: "Uma página da fatura ficou demasiado grande. Reduza a resolução." });
      content.push({ type: "input_image", image_url: image, detail: "high" });
    }
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey },
      body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-6.2-astra", instructions: "És um extrator técnico de faturas de eletricidade e gás em Portugal. Nunca inventes nem calcules consumos. Se houver ambiguidade deixa o campo vazio e explica em observacoes. Nunca incluas nome, morada, NIF, CPE, CUI, telefone ou email.", input: [{ role: "user", content }], max_output_tokens: 1400, store: false })
    });
    const raw = await response.text(); let data = {}; try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (!response.ok) {
      console.error("OpenAI invoice error", response.status, String(data?.error?.message || "").slice(0, 250));
      return res.status(response.status === 429 ? 429 : 502).json({ error: response.status === 429 ? "O limite de utilização da IA foi atingido." : "A análise da fatura está indisponível. Confirme os campos manualmente." });
    }
    const extracted = parseJson(getOutputText(data));
    if (!extracted || typeof extracted !== "object" || Array.isArray(extracted)) return res.status(502).json({ error: "A IA devolveu um formato inválido. Confirme os campos manualmente." });
    const allowed = ["fornecedor","potencia","tarifa","simples","fora","vazio","cheias","ponta","gas","preco_energia","termo_fixo_dia","periodo_fatura","confianca","observacoes"];
    const result = {};
    for (const key of allowed) result[key] = typeof extracted[key] === "string" ? extracted[key].slice(0, 300) : "";
    return res.status(200).json({ extracted: result, mode: images.length ? "vision" : "text", provider: "openai" });
  } catch (error) {
    console.error("OpenAI invoice error", String(error?.message || error).slice(0, 180));
    return res.status(500).json({ error: "Erro interno ao analisar a fatura." });
  }
}
