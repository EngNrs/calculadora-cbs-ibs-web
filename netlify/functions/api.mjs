// Função do Netlify que repassa /api/* para a Calculadora de Tributos (API piloto da Receita).
// Faz no Netlify o mesmo papel que o server.js faz no seu computador.

const API_URL = (process.env.API_URL || 'https://piloto-cbs.tributos.gov.br/servico/calculadora-consumo/api').replace(/\/+$/, '');
const REPASSADOS = ['content-type', 'x-warning-dados-simulados'];

export default async (req) => {
  const url = new URL(req.url);
  const destino = API_URL + url.pathname.replace(/^\/api/, '') + url.search;
  try {
    const resp = await fetch(destino, {
      method: req.method,
      headers: { 'content-type': req.headers.get('content-type') || 'application/json', accept: 'application/json' },
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.text(),
      signal: AbortSignal.timeout(20000),
    });
    const headers = new Headers();
    for (const h of REPASSADOS) if (resp.headers.get(h)) headers.set(h, resp.headers.get(h));
    return new Response(await resp.arrayBuffer(), { status: resp.status, headers });
  } catch (err) {
    return Response.json(
      { title: 'API indisponível', status: 502, detail: `Não consegui falar com a Calculadora (${err.cause?.code || err.name}).` },
      { status: 502 },
    );
  }
};

export const config = { path: '/api/*' };
