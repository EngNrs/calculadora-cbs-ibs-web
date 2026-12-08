# Calculadora CBS/IBS · Interface Web

Interface web simples para a **Calculadora de Tributos da Reforma Tributária do Consumo** (LC 214/2025), que a Receita Federal publicou em código aberto no GitHub em novembro de 2026.

Você informa **data, valor, UF/município, NCM e classificação tributária** e vê o cálculo da **CBS** (federal) e do **IBS** (estadual e municipal), com alíquotas, reduções, memória de cálculo e o JSON trocado com a API.

![Tela da calculadora](docs/screenshot.png)

> ⚠️ Projeto pessoal e **não oficial**. Quem calcula é a API da Receita; esta interface só monta o pedido e apresenta a resposta. Não é orientação fiscal.

## Como funciona

```
Navegador ──► server.js (Node, sem dependências) ──► Calculadora de Tributos (API REST oficial)
              • serve a tela (public/)                • local: http://localhost:8080/api
              • repassa /api/* para a API             • ou o ambiente piloto online da Receita
```

A API oficial não libera CORS, então o navegador não pode chamá-la direto. O `server.js` resolve isso servindo a tela e a API pela mesma origem.

Endpoints da API usados:

| Para quê | Endpoint |
|---|---|
| UFs e municípios | `GET /calculadora/dados-abertos/ufs`, `/ufs/municipios?siglaUf=` |
| Descrição do NCM | `GET /calculadora/dados-abertos/ncm?ncm=&data=` |
| CST e cClassTrib vigentes | `GET /calculadora/dados-abertos/situacoes-tributarias/cbs-ibs?data=` |
| NCM compatível com a classificação | `GET /calculadora/dados-abertos/classificacoes-tributarias/ncm-aplicavel` |
| Cálculo | `POST /calculadora/observabilidade/regime-geral` |

## Como rodar

Requisito: **Node.js 18 ou superior**. Não há `npm install`, porque o projeto não tem dependências.

### Opção 1: API piloto online da Receita (mais fácil)

```bash
npm run piloto
```

Abra http://localhost:3000. Os cálculos vêm do ambiente piloto público da Receita.

### Opção 2: API oficial rodando no seu computador

1. Clone o [meu fork](https://github.com/EngNrs/calculadora-rtc-regime-regular) da API oficial ([`ReceitaFederal/calculadora-rtc-regime-regular`](https://github.com/ReceitaFederal/calculadora-rtc-regime-regular)) e siga o README dele. Você vai precisar do Java 25: gere o banco com Flyway e rode com o perfil `offline`. A API sobe em `http://localhost:8080/api`.
2. Em outro terminal, neste projeto:

```bash
npm start
```

Para apontar para outro endereço, use a variável de ambiente `API_URL`:

```bash
API_URL=http://meu-servidor:8080/api npm start        # Linux/macOS
set API_URL=http://meu-servidor:8080/api && npm start  # Windows (cmd)
```

### Opção 3: modo demonstração (sem API)

```bash
npm run demo
```

Usa um simulador local (`mock/`) com as tabelas reais do repositório oficial (UFs, municípios, NCM, CST, cClassTrib e percentuais de redução), mas com uma **conta simplificada**. Os valores são fictícios, e a tela avisa isso com uma faixa amarela.

### Publicar no Netlify

O projeto já vem com `netlify.toml`. No Netlify, escolha **Add new site → Import an existing project**, selecione este repositório e confirme sem mudar nada (a pasta publicada é `public` e não há comando de build). Lá, quem repassa `/api/*` para a API piloto da Receita é a função `netlify/functions/api.mjs`, e o `server.js` não é usado.

## Regras que a tela respeita

- **2026:** a API usa as alíquotas de referência do ano de teste. A tela **não** envia alíquotas.
- **A partir de 2027:** a API **exige** `aliquotasNominais`, então a tela mostra os campos de alíquota e o resultado volta como `CALCULO_SIMULADO`.
- A resposta da observabilidade é HTTP 200 mesmo com erro no item. A tela lê o `estadoItem` e mostra os erros (por exemplo, `REG-011 NCM não vinculada`).

## Testes

```bash
npm test
```

Testa a montagem do pedido e a leitura da resposta. Um dos casos usa uma resposta real da API piloto (versão 1.7.3).

## Estrutura

```
public/        tela (HTML, CSS, JavaScript puro em módulos ES)
  format.js    funções puras: formatação, montagem do pedido, leitura da resposta
  app.js       interação com a página e chamadas à API
server.js      servidor estático + proxy para a API
mock/          simulador para o modo demonstração
test/          testes com node:test
```

## Próximos passos

- [ ] Vários itens por operação
- [ ] Imposto Seletivo (cerveja, cigarro, veículos…)
- [ ] Busca de NCM por descrição
- [ ] Gerar o XML do grupo de tributação da NF-e (`POST /calculadora/xml/generate`)

## Créditos e licença

- Motor de cálculo: [Calculadora de Tributos](https://github.com/ReceitaFederal/calculadora-rtc-regime-regular), da Receita Federal e do Serpro (licença MIT), também disponível no [meu fork](https://github.com/EngNrs/calculadora-rtc-regime-regular). As tabelas em `mock/fixtures.json` foram extraídas da base de dados desse repositório.
- Esta interface: licença MIT, veja [LICENSE](LICENSE).
