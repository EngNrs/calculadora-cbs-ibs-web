import {
  formatarMoeda, formatarPercentual, limparDescricaoNcm, lerNumero, mascararNcm, somenteDigitos,
  montarOperacao, interpretarResposta, ESTADOS,
} from './format.js';

const API = '/api/calculadora';
const DA = `${API}/dados-abertos`;
const $ = (id) => document.getElementById(id);

const estado = {
  ufs: [],
  municipios: new Map(),      // "Nome" -> codigo
  classificacoes: new Map(),  // texto da opção -> { cst, cClassTrib, descricao }
  ncmValido: false,
  ultimaDataTabelas: null,
};

// ---------- acesso à API ----------

async function api(path, options = {}) {
  const r = await fetch(path, options);
  const texto = await r.text();
  let corpo = null;
  try { corpo = texto ? JSON.parse(texto) : null; } catch { corpo = { detail: texto }; }
  if (!r.ok) {
    const e = new Error(corpo?.detail || corpo?.title || `HTTP ${r.status}`);
    e.status = r.status;
    e.corpo = corpo;
    throw e;
  }
  return { corpo, headers: r.headers };
}

const hojeISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

// ---------- carregamento das tabelas ----------

async function carregarConfig() {
  try {
    const cfg = await (await fetch('/config.json')).json();
    $('fonte-api').textContent = cfg.demo ? 'Simulador local' : `API: ${cfg.api.replace(/^https?:\/\//, '')}`;
    $('fonte-api').classList.toggle('selo-demo', cfg.demo);
    $('aviso-demo').hidden = !cfg.demo;
  } catch {
    $('fonte-api').textContent = 'API desconhecida';
  }
}

async function carregarUfs() {
  const { corpo } = await api(`${DA}/ufs`);
  estado.ufs = corpo.filter((u) => u.codigo < 90).sort((a, b) => a.sigla.localeCompare(b.sigla));
  $('uf').innerHTML = '<option value="">UF</option>' +
    estado.ufs.map((u) => `<option value="${u.sigla}">${u.sigla}</option>`).join('');
}

async function carregarMunicipios(sigla) {
  const input = $('municipio');
  input.value = '';
  estado.municipios.clear();
  $('lista-municipios').innerHTML = '';
  input.disabled = !sigla;
  if (!sigla) return;
  input.placeholder = 'Carregando…';
  const { corpo } = await api(`${DA}/ufs/municipios?siglaUf=${encodeURIComponent(sigla)}`);
  const frag = document.createDocumentFragment();
  for (const m of corpo) {
    estado.municipios.set(m.nome, m.codigo);
    const opt = document.createElement('option');
    opt.value = m.nome;
    frag.appendChild(opt);
  }
  $('lista-municipios').appendChild(frag);
  input.placeholder = `Digite para buscar (${corpo.length} municípios)`;
}

async function carregarClassificacoes(data) {
  if (estado.ultimaDataTabelas === data) return;
  estado.ultimaDataTabelas = data;
  const { corpo } = await api(`${DA}/situacoes-tributarias/cbs-ibs?data=${data}`);
  const anterior = estado.classificacoes.get($('classificacao').value);
  estado.classificacoes.clear();
  const frag = document.createDocumentFragment();
  for (const sit of corpo) {
    for (const c of sit.classificacoesTributarias || []) {
      const texto = `${c.codigo} · CST ${sit.codigo} · ${c.descricao}`;
      estado.classificacoes.set(texto, { cst: sit.codigo, cClassTrib: c.codigo, descricao: c.descricao });
      const opt = document.createElement('option');
      opt.value = texto;
      frag.appendChild(opt);
    }
  }
  $('lista-classificacoes').innerHTML = '';
  $('lista-classificacoes').appendChild(frag);

  // mantém a escolha se ainda existir na nova data; senão sugere 000001
  const manter = anterior && [...estado.classificacoes.entries()].find(([, v]) => v.cClassTrib === anterior.cClassTrib);
  const padrao = [...estado.classificacoes.keys()].find((k) => k.startsWith('000001 '));
  $('classificacao').value = manter ? manter[0] : (padrao || '');
  atualizarInfoClassificacao();
}

// ---------- validações em tempo real ----------

function classificacaoSelecionada() {
  const v = $('classificacao').value.trim();
  if (estado.classificacoes.has(v)) return estado.classificacoes.get(v);
  // aceita só o código digitado (ex.: "200003")
  const cod = somenteDigitos(v);
  if (cod.length === 6) {
    for (const c of estado.classificacoes.values()) if (c.cClassTrib === cod) return c;
  }
  return null;
}

function definirInfo(el, texto, tipo) {
  el.textContent = texto;
  el.className = `dica ${tipo ? `dica-${tipo}` : ''}`;
}

let timerNcm;
function aoDigitarNcm() {
  const input = $('ncm');
  input.value = mascararNcm(input.value);
  estado.ncmValido = false;
  clearTimeout(timerNcm);
  const ncm = somenteDigitos(input.value);
  if (ncm.length < 8) {
    definirInfo($('ncm-info'), ncm ? `${8 - ncm.length} dígito(s) faltando` : '8 dígitos. Ex.: 1006.30.21 (arroz), 2203.00.00 (cerveja), 8517.13.00 (celular)');
    return;
  }
  timerNcm = setTimeout(() => consultarNcm(ncm), 250);
}

async function consultarNcm(ncm) {
  const data = $('data').value;
  definirInfo($('ncm-info'), 'Consultando NCM…');
  try {
    const { corpo } = await api(`${DA}/ncm?ncm=${ncm}&data=${data}`);
    const especifica = corpo.subitem || corpo.item || corpo.subposicao;
    const partes = [corpo.posicao, especifica].map(limparDescricaoNcm).filter(Boolean);
    const desc = [...new Set(partes)].join(' › ');
    const is = corpo.tributadoPeloImpostoSeletivo ? ' · sujeito a Imposto Seletivo (não calculado nesta tela)' : '';
    estado.ncmValido = true;
    definirInfo($('ncm-info'), `${desc || 'NCM encontrado'}${is}`, 'ok');
    validarPar();
  } catch (e) {
    definirInfo($('ncm-info'), e.status === 404 ? 'NCM não encontrado na tabela vigente.' : e.message, 'erro');
  }
}

function atualizarInfoClassificacao() {
  const c = classificacaoSelecionada();
  if (!c) {
    definirInfo($('class-info'), $('classificacao').value ? 'Escolha uma opção da lista.' : 'Na dúvida, use 000001 (tributação integral).', $('classificacao').value ? 'erro' : '');
    return;
  }
  definirInfo($('class-info'), `CST ${c.cst} · ${c.descricao}`);
  validarPar();
}

let timerPar;
function validarPar() {
  clearTimeout(timerPar);
  timerPar = setTimeout(async () => {
    const c = classificacaoSelecionada();
    const ncm = somenteDigitos($('ncm').value);
    if (!c || ncm.length !== 8 || !estado.ncmValido) return;
    try {
      const { corpo } = await api(`${DA}/classificacoes-tributarias/ncm-aplicavel?cClassTrib=${c.cClassTrib}&ncm=${ncm}&dataOcorrenciaFatoGerador=${$('data').value}`);
      if (corpo.valido) definirInfo($('class-info'), `CST ${c.cst} · ${c.descricao} ✓ compatível com o NCM`, 'ok');
      else definirInfo($('class-info'), `CST ${c.cst} · ${c.descricao} — esta classificação não se aplica ao NCM informado`, 'erro');
    } catch { /* validação é só um aviso; o cálculo confirma */ }
  }, 200);
}

function aoMudarData() {
  const data = $('data').value;
  if (!data) return;
  $('bloco-aliquotas').hidden = Number(data.slice(0, 4)) < 2027;
  carregarClassificacoes(data).catch(mostrarErroCarga);
  const ncm = somenteDigitos($('ncm').value);
  if (ncm.length === 8) consultarNcm(ncm);
}

// ---------- cálculo ----------

function erroForm(msg) {
  $('erro-form').textContent = msg;
  $('erro-form').hidden = !msg;
}

function coletarEntrada() {
  const data = $('data').value;
  const valor = lerNumero($('valor').value);
  const uf = $('uf').value;
  const municipio = estado.municipios.get($('municipio').value.trim());
  const ncm = somenteDigitos($('ncm').value);
  const c = classificacaoSelecionada();
  if (!data) throw new Error('Informe a data do fato gerador.');
  if (!(valor > 0)) throw new Error('Informe um valor maior que zero.');
  if (!uf) throw new Error('Escolha a UF.');
  if (!municipio) throw new Error('Escolha um município da lista.');
  if (ncm.length !== 8) throw new Error('O NCM precisa ter 8 dígitos.');
  if (!c) throw new Error('Escolha uma classificação tributária da lista.');
  const aliquotas = {
    cbs: lerNumero($('aliq-cbs').value),
    ibsEstadual: lerNumero($('aliq-ibs-uf').value),
    ibsMunicipal: lerNumero($('aliq-ibs-mun').value),
  };
  if (Number(data.slice(0, 4)) >= 2027 && Object.values(aliquotas).some((v) => !(v >= 0))) {
    throw new Error('Informe as três alíquotas (use 0 se não houver).');
  }
  return { data, valor, uf, municipio, ncm, cst: c.cst, cClassTrib: c.cClassTrib, aliquotas };
}

async function calcular(ev) {
  ev.preventDefault();
  erroForm('');
  let entrada;
  try { entrada = coletarEntrada(); } catch (e) { return erroForm(e.message); }

  const operacao = montarOperacao(entrada);
  const btn = $('btn-calcular');
  btn.disabled = true;
  btn.textContent = 'Calculando…';
  try {
    const { corpo, headers } = await api(`${API}/observabilidade/regime-geral`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(operacao),
    });
    mostrarResultado(entrada, operacao, corpo, headers.get('x-warning-dados-simulados'));
  } catch (e) {
    erroForm(`A API recusou o cálculo: ${e.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Calcular CBS e IBS';
  }
}

function mostrarResultado(entrada, operacao, resposta, avisoSimulado) {
  const r = interpretarResposta(resposta);
  const box = $('resultado');
  box.innerHTML = '';
  box.appendChild($('tpl-resultado').content.cloneNode(true));
  const campo = (n) => box.querySelector(`[data-campo="${n}"]`);

  const est = ESTADOS[r.estado] || { texto: r.estado, tipo: 'erro' };
  campo('estado').textContent = est.texto;
  campo('estado').classList.add(`estado-${est.tipo}`);

  campo('req').textContent = JSON.stringify(operacao, null, 2);
  campo('resp').textContent = JSON.stringify(resposta, null, 2);

  if (r.erros.length) {
    campo('totalTributos').textContent = '—';
    campo('aviso').hidden = false;
    campo('aviso').classList.add('aviso-erro');
    campo('aviso').innerHTML = r.erros
      .map((e) => `<strong>${escapar(e.code || '')} ${escapar(e.title || '')}</strong><br>${escapar(e.detail || '')}`)
      .join('<hr>');
    box.querySelector('.tabela').hidden = true;
    box.querySelector('.resumo').hidden = true;
    box.querySelector('.detalhe').hidden = true;
    return;
  }

  const base = r.base || entrada.valor;
  campo('totalTributos').textContent = formatarMoeda(r.totalTributos);
  campo('base').textContent = formatarMoeda(base);
  campo('valorComTributos').textContent = formatarMoeda(entrada.valor + r.totalTributos);
  campo('carga').textContent = formatarPercentual(base ? (r.totalTributos / base) * 100 : 0, 2);

  if (r.estado === 'CALCULO_SIMULADO' || avisoSimulado) {
    campo('aviso').hidden = false;
    campo('aviso').textContent = 'Resultado de simulação: a partir de 2027 o cálculo usa as alíquotas que você informou.';
  }

  campo('linhas').innerHTML = r.linhas.map((l) => `
    <tr>
      <td>${escapar(l.tributo)}</td>
      <td>${formatarPercentual(l.aliquota)}</td>
      <td>${l.reducao ? formatarPercentual(l.reducao) : '—'}</td>
      <td>${formatarPercentual(l.aliquotaEfetiva)}</td>
      <td class="num">${formatarMoeda(l.valor)}</td>
    </tr>`).join('') + `
    <tr class="total"><td colspan="4">Total</td><td class="num">${formatarMoeda(r.totalTributos)}</td></tr>`;

  campo('memoria').innerHTML = r.linhas
    .filter((l) => l.memoria)
    .map((l) => `<li><strong>${escapar(l.tributo)}:</strong> ${escapar(l.memoria)}</li>`)
    .join('') || '<li>A API não retornou memória de cálculo.</li>';

  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function escapar(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function mostrarErroCarga(e) {
  erroForm(`Não consegui carregar as tabelas da API: ${e.message}`);
}

// ---------- início ----------

async function iniciar() {
  $('data').value = hojeISO() < '2026-01-01' ? '2026-01-01' : hojeISO();
  $('form').addEventListener('submit', calcular);
  $('uf').addEventListener('change', (e) => carregarMunicipios(e.target.value).catch(mostrarErroCarga));
  $('ncm').addEventListener('input', aoDigitarNcm);
  $('classificacao').addEventListener('input', atualizarInfoClassificacao);
  $('classificacao').addEventListener('focus', (e) => e.target.select());
  $('data').addEventListener('change', aoMudarData);
  $('valor').addEventListener('blur', (e) => {
    const n = lerNumero(e.target.value);
    if (n > 0) e.target.value = n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  });

  await carregarConfig();
  try {
    await carregarUfs();
    aoMudarData();
  } catch (e) {
    mostrarErroCarga(e);
  }
}

iniciar();
