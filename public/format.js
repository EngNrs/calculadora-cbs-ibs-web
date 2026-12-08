// Funções puras de formatação e montagem do pedido (testadas em test/).

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

export const formatarMoeda = (n) => brl.format(Number(n) || 0);
const pct2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatarPercentual = (n, casas) => (n === undefined || n === null || n === ''
  ? '—'
  : `${(casas === 2 ? pct2 : pct).format(Number(n))}%`);

/** Limpa descrições da tabela NCM: tira tags HTML e os traços de nível ("-- Telefones" -> "Telefones"). */
export const limparDescricaoNcm = (s) => String(s ?? '')
  .replace(/<[^>]*>/g, '')
  .replace(/^[\s\-–]+/, '')
  .replace(/\s+/g, ' ')
  .trim();

/** "1.234,56" | "1234.56" | "1234,5" -> 1234.56 ; texto inválido -> NaN */
export function lerNumero(texto) {
  if (typeof texto === 'number') return texto;
  let s = String(texto ?? '').trim().replace(/\s|R\$/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

export const somenteDigitos = (s) => String(s ?? '').replace(/\D/g, '');

/** 10063021 -> 1006.30.21 (aceita digitação parcial) */
export function mascararNcm(s) {
  const d = somenteDigitos(s).slice(0, 8);
  return [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8)].filter(Boolean).join('.');
}

/** Data "2026-12-08" -> "2026-12-08T12:00:00-03:00" (meio-dia evita virar o dia por fuso) */
export const dataParaFatoGerador = (data) => `${data}T12:00:00-03:00`;

/**
 * Monta o corpo de POST /calculadora/observabilidade/regime-geral com um item.
 * A partir de 2027 a API exige aliquotasNominais; antes disso, proíbe.
 */
export function montarOperacao({ data, municipio, uf, ncm, cst, cClassTrib, valor, aliquotas }) {
  const item = {
    numero: 1,
    ncm: somenteDigitos(ncm),
    cst,
    cClassTrib,
    baseCalculo: Math.round(valor * 100) / 100,
    quantidade: 1,
    unidade: 'UN',
  };
  if (Number(data.slice(0, 4)) >= 2027) {
    item.aliquotasNominais = {
      cbs: aliquotas.cbs,
      ibsEstadual: aliquotas.ibsEstadual,
      ibsMunicipal: aliquotas.ibsMunicipal,
    };
  }
  return {
    id: `web-${Date.now()}`,
    versao: '1.0.0',
    dhFatoGerador: dataParaFatoGerador(data),
    municipio: Number(municipio),
    uf,
    itens: [item],
  };
}

/** Lê um grupo da resposta (gCBS, gIBSUF, gIBSMun) em formato de linha de tabela. */
function linha(nome, g, chaveAliq, chaveValor, memoria) {
  if (!g) return null;
  return {
    tributo: nome,
    aliquota: g[chaveAliq],
    reducao: g.gRed?.pRedAliq,
    aliquotaEfetiva: g.gRed?.pAliqEfet ?? g[chaveAliq],
    valor: Number(g[chaveValor] ?? 0),
    // versões atuais trazem a memória em IBSCBS.memoriaCalculo; antigas, dentro de cada grupo
    memoria: memoria ?? g.memoriaCalculo,
  };
}

/**
 * Transforma a resposta da observabilidade num resumo para a tela.
 * Retorna { estado, erros, linhas, base, totalTributos }.
 */
export function interpretarResposta(resp) {
  const obj = resp?.objetos?.[0];
  if (!obj) return { estado: 'SEM_RESPOSTA', erros: [], linhas: [], base: 0, totalTributos: 0 };
  const g = obj.tribCalc?.IBSCBS?.gIBSCBS;
  const mem = obj.tribCalc?.IBSCBS?.memoriaCalculo || {};
  const linhas = g
    ? [
        linha('CBS (federal)', g.gCBS, 'pCBS', 'vCBS', mem.cbs),
        linha('IBS estadual', g.gIBSUF, 'pIBSUF', 'vIBSUF', mem.ibsUF),
        linha('IBS municipal', g.gIBSMun, 'pIBSMun', 'vIBSMun', mem.ibsMun),
      ].filter(Boolean)
    : [];
  return {
    estado: obj.estadoItem,
    erros: obj.erros || [],
    linhas,
    cst: obj.tribCalc?.IBSCBS?.CST,
    cClassTrib: obj.tribCalc?.IBSCBS?.cClassTrib,
    base: Number(g?.vBC ?? 0),
    totalTributos: linhas.reduce((s, l) => s + l.valor, 0),
  };
}

export const ESTADOS = {
  CALCULADO: { texto: 'Calculado', tipo: 'ok' },
  CALCULO_SIMULADO: { texto: 'Simulação', tipo: 'alerta' },
  INCONSISTENCIA_ENTRADA: { texto: 'Dados inconsistentes', tipo: 'erro' },
  NAO_IMPLEMENTADO: { texto: 'Não implementado', tipo: 'erro' },
  FALHA_TECNICA: { texto: 'Falha técnica', tipo: 'erro' },
  SEM_RESPOSTA: { texto: 'Sem resposta', tipo: 'erro' },
};
