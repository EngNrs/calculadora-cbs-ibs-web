import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerNumero, mascararNcm, limparDescricaoNcm, montarOperacao, interpretarResposta } from '../public/format.js';

test('lerNumero entende formatos brasileiros e internacionais', () => {
  assert.equal(lerNumero('1.234,56'), 1234.56);
  assert.equal(lerNumero('1234,5'), 1234.5);
  assert.equal(lerNumero('1234.56'), 1234.56);
  assert.equal(lerNumero('R$ 1.000.000'), 1000000);
  assert.ok(Number.isNaN(lerNumero('abc')));
  assert.ok(Number.isNaN(lerNumero('')));
});

test('mascararNcm formata e limita a 8 dígitos', () => {
  assert.equal(mascararNcm('10063021'), '1006.30.21');
  assert.equal(mascararNcm('100630'), '1006.30');
  assert.equal(mascararNcm('1006.30.21999'), '1006.30.21');
});

const base = { municipio: 4314902, uf: 'RS', ncm: '1006.30.21', cst: '200', cClassTrib: '200003', valor: 100, aliquotas: { cbs: 8.8, ibsEstadual: 0.05, ibsMunicipal: 0.05 } };

test('em 2026 não envia aliquotasNominais', () => {
  const op = montarOperacao({ ...base, data: '2026-12-08' });
  assert.equal(op.dhFatoGerador, '2026-12-08T12:00:00-03:00');
  assert.equal(op.itens[0].ncm, '10063021');
  assert.equal(op.itens[0].aliquotasNominais, undefined);
});

test('a partir de 2027 envia aliquotasNominais', () => {
  const op = montarOperacao({ ...base, data: '2027-03-10' });
  assert.deepEqual(op.itens[0].aliquotasNominais, { cbs: 8.8, ibsEstadual: 0.05, ibsMunicipal: 0.05 });
});

test('interpretarResposta lê o exemplo oficial (docs/exemplos.md, item 3)', () => {
  const resp = { objetos: [{ nObj: 3, estadoItem: 'CALCULO_SIMULADO', tribCalc: { IBSCBS: { CST: '200', cClassTrib: '200028', gIBSCBS: {
    vBC: '1200.00',
    gIBSUF: { pIBSUF: '0.05', gRed: { pRedAliq: '60.00', pAliqEfet: '0.02' }, vIBSUF: '0.24' },
    gIBSMun: { pIBSMun: '0.05', gRed: { pRedAliq: '60.00', pAliqEfet: '0.02' }, vIBSMun: '0.24' },
    vIBS: '0.48',
    gCBS: { pCBS: '8.80', gRed: { pRedAliq: '60.00', pAliqEfet: '3.52' }, vCBS: '42.24' },
  } } } }] };
  const r = interpretarResposta(resp);
  assert.equal(r.base, 1200);
  assert.equal(r.linhas.length, 3);
  assert.equal(r.linhas[0].aliquotaEfetiva, '3.52');
  assert.equal(Math.round(r.totalTributos * 100) / 100, 42.72);
});

test('interpretarResposta repassa erros de item', () => {
  const r = interpretarResposta({ objetos: [{ nObj: 1, estadoItem: 'INCONSISTENCIA_ENTRADA', erros: [{ code: 'REG-011' }] }] });
  assert.equal(r.estado, 'INCONSISTENCIA_ENTRADA');
  assert.equal(r.erros[0].code, 'REG-011');
  assert.equal(r.totalTributos, 0);
});

test('limparDescricaoNcm remove traços e tags', () => {
  assert.equal(limparDescricaoNcm('-- Telefones inteligentes (<i>smartphones</i>)'), 'Telefones inteligentes (smartphones)');
  assert.equal(limparDescricaoNcm(null), '');
});

test('interpretarResposta lê a resposta real da API piloto (v1.7.3, memória no IBSCBS)', () => {
  const resp = { objetos: [{ nObj: 1, estadoItem: 'CALCULO_SIMULADO', tribCalc: { IBSCBS: { CST: '000', cClassTrib: '000001',
    gIBSCBS: { vBC: '1250.00', gIBSUF: { pIBSUF: '0.05', vIBSUF: '0.62' }, gIBSMun: { pIBSMun: '0.05', vIBSMun: '0.62' }, vIBS: '1.24', gCBS: { pCBS: '8.80', vCBS: '110.00' } },
    memoriaCalculo: { cbs: 'memória CBS', ibsUF: 'memória UF', ibsMun: 'memória Mun' } } } }] };
  const r = interpretarResposta(resp);
  assert.equal(Math.round(r.totalTributos * 100) / 100, 111.24);
  assert.deepEqual(r.linhas.map((l) => l.memoria), ['memória CBS', 'memória UF', 'memória Mun']);
  assert.equal(r.linhas[1].aliquotaEfetiva, '0.05');
});
