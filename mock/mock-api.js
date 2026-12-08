/**
 * Simulador local da Calculadora de Tributos (modo demonstração).
 *
 * Imita o formato das respostas da API oficial para os endpoints que a
 * interface usa, com tabelas (UFs, municípios, NCM, CST, cClassTrib,
 * percentuais de redução) extraídas da base de dados publicada no repositório
 * oficial. O CÁLCULO, porém, é uma conta simplificada feita aqui:
 * base × alíquota × (1 − redução). Não use estes valores para nada real.
 */
import { readFileSync } from 'node:fs';

const fx = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'));

const CBS = 2, IBSUF = 3, IBSMUN = 4;
const ALIQ_REF_2026 = { [CBS]: 0.9, [IBSUF]: 0.1, [IBSMUN]: 0 };

const vigente = (ini, fim, data) => (!ini || ini.slice(0, 10) <= data) && (!fim || fim.slice(0, 10) >= data);
const problem = (status, detail, title) => ({ status, body: { type: 'about:blank', title: title || (status === 404 ? 'Not Found' : 'Bad Request'), status, detail } });
const ok = (body, headers) => ({ status: 200, body, headers });
const r2 = (n) => (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);

function situacoesComClassificacoes(data) {
  return fx.situacoes
    .filter((s) => vigente(s.ini, s.fim, data))
    .map((s) => ({
      id: s.id,
      codigo: s.codigo,
      descricao: s.descricao,
      classificacoesTributarias: fx.classificacoes
        .filter((c) => c.sitId === s.id && vigente(c.ini, c.fim, data))
        .map((c) => ({ codigo: c.codigo, descricao: c.descricao })),
    }))
    .filter((s) => s.classificacoesTributarias.length);
}

function classificacao(codigo, data) {
  return fx.classificacoes.find((c) => c.codigo === codigo && vigente(c.ini, c.fim, data));
}

function ncmAplicavel(cls, ncm, data) {
  const regras = fx.ncmAplicavel[String(cls.id)];
  if (!regras) return true; // classificação sem lista de NCM: aceita qualquer NCM
  return regras.some(([prefixo, ini, fim]) => ncm.startsWith(prefixo) && vigente(ini, fim, data));
}

function reducao(cls, tributo, data) {
  const r = cls.red.find(([tb, , ini, fim]) => tb === tributo && vigente(ini, fim, data));
  return r ? r[1] : 0;
}

function consultarNcm(ncm, data) {
  if (!/^\d+$/.test(ncm || '')) return problem(400, 'O campo NCM deve conter apenas dígitos.');
  if (!fx.ncm[ncm]) return problem(404, `NCM de código ${ncm} não encontrada.`);
  const nivel = (n) => fx.ncm[ncm.slice(0, n)];
  return ok({
    tributadoPeloImpostoSeletivo: false,
    temAliquotaAdValorem: false,
    temAliquotaAdRem: false,
    capitulo: nivel(2), posicao: nivel(4), subposicao: nivel(6), item: nivel(7), subitem: nivel(8),
  });
}

function calcularItem(item, data, ano) {
  const erro = (code, title, pointer, detail) => ({ nObj: item.numero, estadoItem: 'INCONSISTENCIA_ENTRADA', erros: [{ code, title, pointer, detail }] });
  const p = `#/itens/${item.numero - 1}`;
  const cls = classificacao(item.cClassTrib, data);
  if (!cls) return erro('REG-003', 'Classificação inexistente', `${p}/cClassTrib`, `Classificação Tributária ${item.cClassTrib} não encontrada na data.`);
  if (item.ncm && !fx.ncm[item.ncm]) return erro('REG-010', 'NCM inexistente', `${p}/ncm`, `NCM de código ${item.ncm} não encontrada.`);
  if (item.ncm && !ncmAplicavel(cls, item.ncm, data)) {
    return erro('REG-011', 'NCM não vinculada', `${p}/ncm`, `NCM de código ${item.ncm} não vinculada à Classificação Tributária de código ${item.cClassTrib} (CBS e IBS)`);
  }
  const base = Number(item.baseCalculo);
  if (!(base >= 0)) return erro('REG-020', 'Base de cálculo inválida', `${p}/baseCalculo`, 'Informe a base de cálculo.');

  let aliq;
  if (ano >= 2027) {
    const a = item.aliquotasNominais;
    if (!a) return erro('REG-030', 'Alíquotas obrigatórias', `${p}/aliquotasNominais`, 'A partir de 2027, aliquotasNominais é obrigatório.');
    aliq = { [CBS]: Number(a.cbs), [IBSUF]: Number(a.ibsEstadual), [IBSMUN]: Number(a.ibsMunicipal) };
  } else {
    if (item.aliquotasNominais) return erro('REG-031', 'Alíquotas proibidas', `${p}/aliquotasNominais`, 'Antes de 2027, aliquotasNominais não deve ser informado.');
    aliq = ALIQ_REF_2026;
  }

  const grupo = (tributo, chaveP, chaveV) => {
    const pAliq = aliq[tributo];
    const red = reducao(cls, tributo, data);
    const efet = pAliq * (1 - red / 100);
    const valor = (base * efet) / 100;
    const g = { [chaveP]: r2(pAliq) };
    if (red > 0) g.gRed = { pRedAliq: r2(red), pAliqEfet: r2(efet) };
    g[chaveV] = r2(valor);
    const memoria = `[SIMULADOR] Base de R$ ${r2(base)} × alíquota de ${r2(pAliq)}%${red ? ` com redução de ${r2(red)}%` : ''}.`;
    return { g, valor, memoria };
  };
  const uf = grupo(IBSUF, 'pIBSUF', 'vIBSUF');
  const mun = grupo(IBSMUN, 'pIBSMun', 'vIBSMun');
  const cbs = grupo(CBS, 'pCBS', 'vCBS');
  const cst = fx.situacoes.find((s) => s.id === cls.sitId)?.codigo;
  return {
    nObj: item.numero,
    estadoItem: ano >= 2027 ? 'CALCULO_SIMULADO' : 'CALCULADO',
    tribCalc: {
      IBSCBS: {
        CST: item.cst || cst,
        cClassTrib: item.cClassTrib,
        gIBSCBS: { vBC: r2(base), gIBSUF: uf.g, gIBSMun: mun.g, vIBS: r2(uf.valor + mun.valor), gCBS: cbs.g },
        memoriaCalculo: { cbs: cbs.memoria, ibsUF: uf.memoria, ibsMun: mun.memoria },
      },
    },
    _v: { base, uf: uf.valor, mun: mun.valor, cbs: cbs.valor },
  };
}

function calcular(bodyText) {
  let op;
  try { op = JSON.parse(bodyText); } catch { return problem(400, 'JSON inválido.'); }
  const data = String(op.dhFatoGerador || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return problem(400, 'Informe dhFatoGerador.');
  const ano = Number(data.slice(0, 4));
  const objetos = (op.itens || []).map((it) => calcularItem(it, data, ano));
  const okItens = objetos.filter((o) => o._v);
  const soma = (k) => okItens.reduce((s, o) => s + o._v[k], 0);
  const vUF = soma('uf'), vMun = soma('mun'), vCbs = soma('cbs'), vBase = soma('base');
  objetos.forEach((o) => delete o._v);
  return ok(
    {
      objetos,
      total: { tribCalc: { IBSCBSTot: {
        vBCIBSCBS: r2(vBase),
        gIBS: { gIBSUF: { vIBSUF: r2(vUF) }, gIBSMun: { vIBSMun: r2(vMun) }, vIBS: r2(vUF + vMun) },
        gCBS: { vCBS: r2(vCbs) },
      } } },
    },
    ano >= 2027 ? { 'x-warning-dados-simulados': '1' } : undefined,
  );
}

export function handle(method, pathWithQuery, body) {
  const url = new URL(pathWithQuery, 'http://mock');
  const q = (k) => url.searchParams.get(k);
  const p = url.pathname.replace(/\/+$/, '');
  const DA = '/calculadora/dados-abertos';

  if (method === 'GET' && p === `${DA}/versao`) return ok({ versaoApp: 'simulador-local', descricaoVersaoDb: 'tabelas do repositório oficial' });
  if (method === 'GET' && p === `${DA}/ufs`) return ok(fx.ufs);
  if (method === 'GET' && p === `${DA}/ufs/municipios`) {
    const uf = fx.ufs.find((u) => u.sigla === (q('siglaUf') || '').toUpperCase());
    if (!uf) return problem(404, 'UF não encontrada.');
    return ok((fx.municipios[String(uf.codigo)] || []).map(([codigo, nome]) => ({ codigo, nome })));
  }
  if (method === 'GET' && p === `${DA}/situacoes-tributarias/cbs-ibs`) return ok(situacoesComClassificacoes(q('data')));
  if (method === 'GET' && p === `${DA}/ncm`) return consultarNcm(q('ncm'), q('data'));
  if (method === 'GET' && p === `${DA}/classificacoes-tributarias/ncm-aplicavel`) {
    const data = q('dataOcorrenciaFatoGerador');
    const cls = classificacao(q('cClassTrib'), data);
    if (!cls) return problem(404, 'Classificação Tributária não encontrada.');
    const ncm = q('ncm') || '';
    if (ncm.length !== 8) return problem(400, 'O campo NCM deve ter exatamente 8 dígitos.');
    return ok({ cClassTrib: cls.codigo, ncm, dataOcorrenciaFatoGerador: data, valido: ncmAplicavel(cls, ncm, data) });
  }
  if (method === 'POST' && p === '/calculadora/observabilidade/regime-geral') return calcular(body);
  return problem(404, `Endpoint ${method} ${p} não existe no simulador.`);
}

