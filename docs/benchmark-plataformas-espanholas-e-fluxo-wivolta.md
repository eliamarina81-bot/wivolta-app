# Benchmark funcional — plataformas espanholas de energia

Data de consulta: 2026-12-04

Este documento regista padrões funcionais observados publicamente. Não copia código, textos protegidos, marca, interface integral ou bases de dados de terceiros. A adaptação final deve respeitar o enquadramento português e os contratos reais dos parceiros Wivolta.

## Plataformas analisadas

### Roams — fluxo invoice-first
Fonte: https://roams.es/energia/

Padrões observados:
- Primeiro ecrã começa pelo upload da fatura (PDF/JPG/PNG), com seleção de eletricidade ou gás e consentimento explícito de privacidade.
- Alternativa manual para quem não tem fatura.
- Explica a análise automática e o que extrai da fatura; permite avançar com CUPS.
- Compara luz, gás e dual; separa tarifários fixos, horários, indexados e regulados.
- Mostra preço de energia e termo fixo/potência, permanência e serviços adicionais.
- Acompanha a mudança com consultor e promete revisão periódica do contrato, fim de promoções e alertas de renovação.
- Posiciona acompanhamento humano como suporte de processo, não como chat genérico.

Adaptação Wivolta:
- Upload deve ser a primeira ação, sem obrigar a criar conta antes de entregar valor.
- Extrair dados estruturados, apresentar ecrã de confirmação campo a campo e permitir corrigir manualmente.
- Comparar eletricidade e gás separadamente e em conjunto apenas quando a oferta dual real existir.
- Separar preço base, desconto condicional, fidelização e serviços obrigatórios.
- Criar linha temporal de adesão e acompanhamento pós-contrato.

### Selectra — personalização e decisão informada
Fonte: https://selectra.es/energia/en/electricity-comparator-in-spain

Padrões observados:
- Recolhe histórico de mudança de fornecedor e data da última mudança, porque promoções podem expirar.
- Pergunta preferências e tipo de tarifa antes de mostrar opções.
- Usa fatura para cálculo preciso; sem fatura, recolhe dados para estimativa e identifica-a como estimativa.
- Oferece ordenação por preço e por classificação editorial (Selectra Score), não apenas preço.
- Encaminha para especialista que ajuda com adesão e documentação.
- Expõe permanência, duração promocional e serviços.

Adaptação Wivolta:
- Guardar fornecedor atual, data da última alteração, início/fim de promoção e preferência por preço fixo/indexado/sem fidelização.
- Distinguir resultados calculados com fatura validada de resultados estimados por dados introduzidos.
- Mostrar motivos da recomendação (custo, estabilidade, fidelização, serviços), nunca uma pontuação opaca.
- Só avançar para adesão depois da escolha expressa e confirmação dos dados.

### FacturaAI — automatização da leitura
Fonte: https://facturaai.es/

Padrões publicamente anunciados:
- Upload de foto ou PDF e extração automática de fornecedor, CUPS, consumo, tarifa e importes.
- Permite reencaminhar a fatura por email.
- Compara ofertas com base no consumo identificado e gera recomendações.
- Alerta para variações de preço.

Adaptação Wivolta:
- Pipeline de leitura: extração local PDF/texto → OCR de imagem → IA apenas com consentimento explícito e minimização de dados.
- Extrair campos com confiança por campo, origem/página e evidência textual.
- Nunca enviar campos incertos diretamente para o motor; exigir confirmação humana.
- Importação por email só depois de existir um endereço de ingestão e fluxo RGPD/segurança testado.

## Processo de mudança de fornecedor — o que deve acontecer na Wivolta

O modelo operacional espanhol consultado descreve o novo comercializador como responsável por tratar a mudança depois de o cliente contratar. A CNMC destaca consentimento, comparação das condições, permanência, serviços e direito de desistência em contratos à distância. Os prazos espanhóis não devem ser copiados para Portugal.

Fluxo Wivolta proposto:
1. Cliente envia fatura e aceita separadamente análise da fatura e contacto comercial.
2. Leitor extrai CPE/CUI, titular, morada, potência, ciclo, consumos, preços, datas, fornecedor e condições; cliente confirma/corrige.
3. Motor calcula a situação atual e compara apenas ofertas documentadas, vigentes, elegíveis e com a mesma base fiscal.
4. Resultado explica custo atual vs custo proposto, diferença anual estimada, premissas, descontos condicionais, fidelização, serviços obrigatórios, duração e validade da oferta.
5. Antes de avançar, valida penalização/permanência, fim de campanha, débitos/impedimentos comunicados pelo fornecedor e se o titular/dados de instalação coincidem.
6. Cliente escolhe explicitamente uma oferta; gera-se resumo pré-contratual e recolhem-se documentos/autorização exigidos pelo parceiro.
7. A Wivolta encaminha a adesão ao canal autorizado do comercializador/parceiro. Não declarar mudança submetida/confirmada até receber referência ou confirmação do parceiro.
8. Estados visíveis: por confirmar → documentação pendente → autorização do cliente → enviada ao parceiro → em validação → aceite/rejeitada → mudança agendada → ativa → primeira fatura conferida.
9. Notificações em cada transição e registo auditável de quem fez o quê, quando e com que consentimento.
10. Após ativação, confirmar primeira fatura e guardar tarifa/preços efetivos; monitorizar fim de desconto e revisão aos 90 dias.

## Requisitos técnicos prioritários

### Leitor de faturas
- Extrair campos de eletricidade e gás; não converter m³ em kWh sem fator de conversão/documento explícito.
- Identificar ciclo simples/bi/tri e períodos faturados reais.
- Separar consumos faturados de históricos/gráficos e leituras do contador.
- Identificar preços unitários, termo diário, IVA, taxas, descontos, serviços, fidelização, data de validade e período da fatura.
- Guardar confiança/evidência e estado: extraído, confirmado pelo cliente, pendente de revisão.
- Limpar dados temporários ao iniciar nova fatura.

### Comparador
- Usar exatamente o consumo confirmado do cliente para todas as ofertas do mesmo ciclo.
- Não misturar preços com e sem IVA; não aplicar descontos condicionais no preço base.
- Ofertas incompletas, expiradas ou sem origem documental ficam pendentes e não entram no ranking.
- Distinguir estimativa energética de total real da fatura, incluindo impostos/taxas quando os dados permitirem.
- Suportar residencial e empresarial com regras próprias; empresas passam por revisão manual.

### AutoSwitch / gestão de contrato
- Motor de elegibilidade deve verificar poupança líquida depois de penalização, serviços e perda de benefícios.
- Alertas de fim de promoção e revisão periódica.
- Nunca submeter contrato, mudar fornecedor ou alterar potência sem aprovação explícita e registada do titular.
- O fluxo técnico de adesão depende dos parceiros e dos respetivos formulários/APIs; não inventar integração direta com distribuidores.

## Limites e enquadramento
- A CNMC indica, para Espanha, que o cliente escolhe o fornecedor, o processo de mudança é gratuito e o novo fornecedor trata dos trâmites; a orientação também recomenda verificar cláusulas de cancelamento e serviços adicionais.
- A página Selectra consultada descreve prazo espanhol de eletricidade de 10 dias úteis desde fevereiro de 2026. Não usar esse prazo em Portugal.
- Em Portugal, implementar o processo com base na legislação, procedimentos ERSE/operador de rede e instruções de cada comercializador/parceiro. Confirmar prazos e documentos antes de os apresentar ao cliente.

## Fontes
- Roams, comparador de energia: https://roams.es/energia/
- Selectra, comparador: https://selectra.es/energia/en/electricity-comparator-in-spain
- FacturaAI: https://facturaai.es/
- CNMC, guia de mudança de comercializador: https://cnmc.es/sectores-que-regulamos/energia/cambio-de-comercializador-en-espa%C3%B1a/guia-informativa
- Selectra, prazos e processo de mudança em Espanha: https://selectra.es/energia/noticias/cambio-compania-luz-2026-plazo-sin-corte
