export default async function handler(req, res) {
  if (req.method === "GET") {
    return res.status(200).json({ configured: Boolean(process.env.OPENROUTER_API_KEY), provider: "openrouter", mode: "free" });
  }
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "Método não permitido." }); }
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return res.status(503).json({ error: "O chat está preparado, mas falta configurar a chave gratuita OpenRouter no ambiente Preview." });
  try {
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) return res.status(400).json({ error: "Escreva uma pergunta." });
    if (prompt.length > 4000) return res.status(413).json({ error: "A pergunta é demasiado longa (máximo 4000 caracteres)." });
    const system = "És a assistente informativa da Wivolta, em Portugal, especializada em eletricidade e gás. Responde em português europeu, de forma clara e prática. Não inventes preços, tarifas, campanhas, validade, parcerias, condições contratuais, dados ERSE ou poupanças. Não afirmes ter acesso a preços em tempo real, contas de clientes, faturas, nem capacidade de mudar contratos ou executar Auto-Switch. Quando não houver dados confirmados, diz isso claramente e recomenda consultar o simulador oficial da ERSE em https://simuladorprecos.erse.pt/. Não peças NIF, CPE, CUI, morada, dados bancários ou faturas completas. Se receberes dados pessoais, não os repitas. Distingue sempre informação geral de condições contratuais específicas.";
    const upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json", "HTTP-Referer": "https://wivolta.vercel.app", "X-Title": "Wivolta" },
      body: JSON.stringify({ model: "openrouter/free", messages: [{ role: "system", content: system }, { role: "user", content: prompt }], temperature: 0.3, max_tokens: 900 })
    });
    const raw = await upstream.text();
    let data = {}; try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (!upstream.ok) {
      console.error("OpenRouter chat error", upstream.status, String(data?.error?.message || "").slice(0, 180));
      if (upstream.status === 429) return res.status(429).json({ error: "O limite gratuito do serviço foi atingido ou o modelo está temporariamente ocupado. Tente mais tarde." });
      return res.status(502).json({ error: "O serviço gratuito de IA não respondeu corretamente. Tente novamente mais tarde." });
    }
    const reply = data?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) return res.status(502).json({ error: "A IA não devolveu uma resposta válida." });
    return res.status(200).json({ reply: reply.trim(), provider: "openrouter", mode: "free" });
  } catch (error) {
    console.error("Wivolta chat error", String(error?.message || error).slice(0, 180));
    return res.status(500).json({ error: "Não foi possível contactar o serviço de IA." });
  }
}
