const SYSTEM = "És a assistente única da Wivolta, em Portugal, especializada em eletricidade, gás e eficiência energética. Responde em português europeu, de forma clara e prática. Nunca inventes tarifas, preços, datas, parcerias, condições, legislação ou dados ERSE. Se não houver dados atuais comprovados, diz isso. Não afirmes que a Wivolta consegue mudar contratos ou monitorizar preços se a função não estiver efetivamente ativa. Não peças nem repitas NIF, CPE, CUI, morada, dados bancários ou faturas completas. Sobre o CPE, explica que é o Código do Ponto de Entrega e aparece na fatura de eletricidade, geralmente nos dados do contrato ou local de consumo. Distingue estimativas de valores contratuais. Não dês aconselhamento oficial nem substituas o comercializador.";

function getOutputText(data) {
  if (typeof data?.output_text === "string") return data.output_text.trim();
  return (data?.output || []).flatMap(item => item?.content || [])
    .filter(part => part?.type === "output_text" && typeof part.text === "string")
    .map(part => part.text).join("\n").trim();
}

export default async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Método não permitido." }); }
  if (process.env.OPENAI_API_ENABLED !== "true") return res.status(503).json({ error: "A IA OpenAI ainda não está ativada neste ambiente de testes." });
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "Falta configurar OPENAI_API_KEY neste ambiente." });
  try {
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) return res.status(400).json({ error: "Escreva uma pergunta." });
    if (prompt.length > 4000) return res.status(413).json({ error: "A pergunta é demasiado longa (máximo 4000 caracteres)." });
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey },
      body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-6.2-astra", instructions: SYSTEM, input: prompt, max_output_tokens: 900, store: false })
    });
    const raw = await response.text(); let data = {}; try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (!response.ok) {
      console.error("OpenAI chat error", response.status, String(data?.error?.message || "").slice(0, 250));
      return res.status(502).json({ error: response.status === 429 ? "O limite de utilização da IA foi atingido. Tente mais tarde." : "A IA não conseguiu responder neste momento." });
    }
    const reply = getOutputText(data);
    if (!reply) return res.status(502).json({ error: "A IA não devolveu uma resposta válida." });
    return res.status(200).json({ reply, provider: "openai" });
  } catch (error) {
    console.error("OpenAI chat internal error", String(error?.message || error).slice(0, 180));
    return res.status(500).json({ error: "Erro interno ao processar a pergunta." });
  }
}
