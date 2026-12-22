const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const html=fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8")+"<script>"+require("node:fs").readFileSync(require("node:path").join(__dirname,"..","lib/app-main.js"),"utf8")+"</script>";
const startHelpers=html.indexOf("function normCode(s){");
const endHelpers=html.indexOf("function parseSimpleConsumptionRows(text){",startHelpers);
const startParser=endHelpers;
const endParser=html.indexOf("function mostrarCampos",startParser);
assert.ok(startHelpers>=0&&endHelpers>startHelpers&&endParser>startParser,"parser source available");
const ctx=vm.createContext({console,Intl,Number,Math});
vm.runInContext(html.slice(startHelpers,endHelpers),ctx);
vm.runInContext(html.slice(startParser,endParser),ctx);
const invoice=`GOLDENERGY — ENERGIA, S.A.
DOCUMENTO DE TESTE (NÃO REAL)
NIPC: 508 552 023
Fatura Conjunta n.º: FT 2026/009412
Data de emissão: 05/11/2026
Data limite de pagamento: 28/11/2026
Período de faturação: 01/10/2026 a 31/10/2026 (31 dias)
DADOS DO CLIENTE E DO CONTRATO
Titular: João Manuel Pereira Silva
NIF: 234 567 890
Morada de fornecimento: Rua do Vale, n.º 14, 2300-450 Tomar
CPE (Eletricidade): PT0002000012345678AB
CUI (Gás Natural): PT0901000098765432CD
1. ELETRICIDADE — CPE PT0002000012345678AB
Potência contratada: 6,9 kVA
Opção horária: Bi-horária (Ciclo Semanal)
Leituras (31 dias):
Fora de vazio: inicial 12.400 kWh -> final 12.640 kWh (Leitura real)
Vazio: inicial 8.150 kWh -> final 8.310 kWh (Leitura real)
Termo de potência: 17,98 €
Energia Fora de vazio (240 kWh x 0,1650 €/kWh): 39,60 €
Energia Vazio (160 kWh x 0,1050 €/kWh): 16,80 €
Desconto comercial: -5,00 €
IEC (400 kWh x 0,0010 €/kWh): 0,40 €
Taxa exploração DGEG: 0,07 €
Subtotal Eletricidade (sem IVA): 69,85 €
IVA eletricidade: 9,82 €
TOTAL ELETRICIDADE (com IVA): 79,67 €
2. GÁS NATURAL — CUI PT0901000098765432CD
Escalão tarifário: Escalão 2 (226 a 5.140 kWh/ano)
Contador: inicial 4.510,00 m³ -> final 4.532,00 m³ (Leitura real)
Consumo medido 22,00 m³
Fator de conversão PCS: 11,65 kWh/m³
Termo fixo: 7,44 €
Energia gás natural (256,30 kWh x 0,1100 €/kWh): 28,19 €
ISP (256,30 kWh x 0,0147 €/kWh): 3,77 €
Subtotal Gás Natural (sem IVA): 39,40 €
IVA gás: 9,06 €
TOTAL GÁS NATURAL (com IVA): 48,46 €
3. RESUMO DO DOCUMENTO
Total Eletricidade (c/ IVA): 79,67 €
Total Gás Natural (c/ IVA): 48,46 €
VALOR TOTAL A PAGAR NESTE PERÍODO (c/ IVA): 128,13 €`;
const d=ctx.parseFaturaText(invoice);
const out={fornecedor:d.fornecedor,cpe:d.cpe,cui:d.cui,potencia_kva:d.potencia,opcao_horaria:d.tarifa,fora_de_vazio_kwh:d.fora,vazio_kwh:d.vazio,gas_m3:d.gas_m3,pcs_kwh_m3:d.gas_pcs_kwh_m3,gas_kwh:d.gas_kwh,escalao_gas:d.gas_escalao,periodo_inicio:d.periodo_inicio,periodo_fim:d.periodo_fim,total_fatura:d.total_fatura,subtotal_eletricidade_sem_iva:d.subtotal_eletricidade_sem_iva,total_eletricidade:d.total_eletricidade,subtotal_gas_sem_iva:d.subtotal_gas_sem_iva,total_gas:d.total_gas,total_conjunto:d.total_fatura};
console.log("GOLDENERGY TEST — OUTPUT REAL DO PARSER LOCAL");
console.log(JSON.stringify(out,null,2));
assert.equal(d.fornecedor,"Goldenergy");
assert.equal(d.cpe,"PT0002000012345678AB");
assert.equal(d.cui,"PT0901000098765432CD");
assert.equal(d.potencia,"6.9");
assert.equal(d.tarifa,"bi-horário");
assert.equal(d.fora,"240");
assert.equal(d.vazio,"160");
assert.equal(d.gas_m3,22);
assert.equal(d.gas_pcs_kwh_m3,11.65);
assert.equal(d.gas_kwh,256.3);
assert.equal(d.gas_escalao,2);
assert.equal(d.periodo_inicio,"2026-10-01");
assert.equal(d.periodo_fim,"2026-10-31");
assert.equal(d.total_fatura,"128.13");
assert.equal(d.subtotal_eletricidade_sem_iva,69.85);
assert.equal(d.total_eletricidade,79.67);
assert.equal(d.subtotal_gas_sem_iva,39.40);
assert.equal(d.total_gas,48.46);
assert.match(html,/id="ocr-openai-consent"/,"reconhecimento IA só com consentimento explícito");
assert.match(html,/consentRecord\.submission_id!==String\(window\.wivoltaInvoiceSessionId/,"IA bloqueada sem consentimento desta fatura");
for(const id of ["ocr-gas-m3","ocr-gas-pcs","ocr-gas-escalao"])assert.match(html,new RegExp('id="'+id+'"'),"campo de confirmação "+id);
for(const id of ["wivolta-summary-gas-m3","wivolta-summary-gas-pcs","wivolta-summary-gas-escalao"])assert.ok(html.includes('id="'+id+'"'),"resumo local "+id);
assert.match(html,/gas_m3:"ocr-gas-m3"[\s\S]{0,100}gas_pcs_kwh_m3:"ocr-gas-pcs"[\s\S]{0,100}gas_escalao:"ocr-gas-escalao"/,"parser local preenche os três campos próprios");
assert.match(html,/gasM3:\$\("ocr-gas-m3"\)[\s\S]{0,100}gasPcs:\$\("ocr-gas-pcs"\)[\s\S]{0,100}gasEscalao:\$\("ocr-gas-escalao"\)/,"retrato de confirmação inclui os três campos");
assert.match(html,/gas_m3:get\("ocr-gas-m3"\)[\s\S]{0,100}gas_pcs_kwh_m3:get\("ocr-gas-pcs"\)[\s\S]{0,100}gas_escalao:get\("ocr-gas-escalao"\)/,"dados confirmados incluem m³ PCS e escalão");
assert.match(html,/summaryText\("wivolta-summary-gas-m3"[\s\S]{0,400}summaryText\("wivolta-summary-gas-escalao"/,"resumo visual atualizado logo na leitura local");

console.log("PASS — Goldenergy luz+gás; parser local verificado.");
