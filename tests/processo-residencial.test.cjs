const fs=require('fs');const assert=require('assert');
const index=fs.readFileSync(__dirname+'/../index.html','utf8');
const admin=fs.readFileSync(__dirname+'/../admin.html','utf8');
// FAQ pública por comercializadora
for(const s of ['Depois de escolher a oferta, o que acontece?','Iberdrola:</strong> link de consentimento + chamada + SMS a responder SIM','Endesa:</strong> assinar a tabela de preços + chamada','Repsol:</strong> assinatura digital + chamada','Galp:</strong> chamada de validação','MEO Energia:</strong> SMS','EDP:</strong> contrato assinado e devolvido por e-mail','Se não confirmares, não muda nada'])assert(index.includes(s),s);
// aviso spam na FAQ e na mensagem de sucesso
assert((index.match(/spam\/promoções/g)||[]).length>=3,'spam aviso FAQ+sucesso+assistente');
assert(index.includes('Vê também o spam/promoções, a confirmação pode ir para lá.'),'sucesso spam');
// checklist/modelo só interno: no admin, nunca no index público
for(const s of ['Processo residencial — checklist por cliente','Modelo EDP','Só conta como ganho depois de ativado'])assert(admin.includes(s),s);
for(const s of ['checklist por cliente','Modelo EDP','Só conta como ganho'])assert(!index.includes(s),'interno vazou: '+s);
console.log('processo-residencial: ok');
