# Roadmap

Planejamento dos próximos passos do repositório. Cada etapa vira uma exploração (`openspec-explore`) seguida de uma change (`openspec-propose`). As decisões já fixadas estão em `openspec/config.yaml`; este arquivo registra apenas a ordem e o que falta decidir.

**Legenda:** ✅ concluído · 🟡 em andamento · 🟢 definido, pronto para aplicar · ⚪ a explorar

---

**Ordem:** tudo é construído e validado localmente primeiro (Anvil, scripts na máquina). Publicação, remoto e CI ficam para a última etapa.

## Visão geral

| # | Etapa | Tipo | Depende de | Status |
|---|---|---|---|---|
| 0 | Preparação do ambiente local | tarefa | — | ✅ Foundry, Node e git locais |
| 1 | `add-core-multichain-adapters` | change | 0 | ✅ arquivada em 2026-12-15 |
| 2 | `add-telemetry` | change | 1 | ✅ arquivada em 2026-12-15 |
| 3 | `add-abi-rest-handler` | change | 1 (2 opcional) | ✅ arquivada em 2026-12-15 |
| 4 | Avaliação para o artigo (local) | estudo (fora da biblioteca) | 1, 2 (3 para o estudo de caso) | ✅ 4.1 a 4.5 concluídos e reproduzíveis, um comando por experimento |
| 5 | Fase 2 (backlog) | changes futuras | 1 | ⚪ |
| 6 | Publicação e CI | change | 1–5 | ⚪ por último |

---

## 0. Preparação do ambiente local ✅

- Foundry (`anvil` e `forge`) instalado em `~/.foundry/bin`; a suíte o encontra mesmo fora do PATH.
- Node 22, 24 e 26 via `fnm`; suíte completa testada no 22, 24 e 26.
- Repositório git local com o histórico das changes.

Nome, escopo npm, licença e remoto passaram para a etapa 6.

---

## 1. `add-core-multichain-adapters` ✅

Fundação: monorepo, cliente gerado da ABI, multi-rede (`on`/`all`), adaptadores viem e web3.js v1, normalização, erros, nonce, gas com teto de custo e suíte de conformidade. Artefatos em `openspec/changes/add-core-multichain-adapters/`.

**Atenção ao aplicar:** a primeira tarefa é o spike de saídas brutas (`docs/spike-saidas-brutas.md`). Ele valida as regras de normalização e já é material para o artigo. Divergências encontradas devem atualizar o design antes de seguir.

**Pronto quando:** a suíte de conformidade passa nos dois adaptadores e a change é arquivada.

---

## 2. `add-telemetry` ✅

Medir automaticamente cada operação, por função e por rede. É a base do experimento de custo e latência do artigo, por isso vem antes da API REST.

**Explorar:**
- Métricas: `gasUsed`, `effectiveGasPrice`, `costWei`, latência de envio até o recibo, latência de leitura, falhas por `kind`.
- Onde os dados ficam: callback/hook por evento, agregação em memória ou exportação (JSON/CSV) — qual o mínimo que o experimento precisa.
- Custo da medição: a telemetria não pode alterar a latência que mede (comparação justa entre adaptadores).
- Se deve ser ligada por padrão ou opcional.

**Pronto quando:** um script roda N operações em duas redes e gera um arquivo com as métricas por função, rede e adaptador.

---

## 3. `add-abi-rest-handler` ✅

Gerar, a partir da ABI, endpoints HTTP como handler agnóstico (Web `Request` → `Response`), plugável em Express, Fastify, Hono etc.

**Explorar:**
- Mapeamento de rotas: `GET` para leitura, `POST` para transação e deploy; rede e endereço no caminho ou na configuração.
- Serialização de `bigint` e entrada de argumentos (JSON com inteiros como string).
- **Segurança (prioridade):** endpoints de escrita assinam com a chave privada do servidor. É preciso decidir autenticação/autorização, lista de funções expostas (allowlist) e uso do teto `maxCostWei` como proteção obrigatória.
- Como expor `all()` e deploy multi-rede via HTTP, ou se ficam de fora.
- Geração de documentação OpenAPI.
- Mapeamento de `ChainError.kind` para status HTTP.

**Pronto quando:** o mesmo handler funciona plugado em pelo menos dois frameworks e cobre leitura, transação e erro.

---

## 4. Avaliação para o artigo (local) ✅

Fica na pasta `../biblioteca-avaliacao`, fora deste repositório (que será só a biblioteca), e usa os pacotes daqui como dependência local (`file:` apontando para `packages/*`, após `npm run build`), sem publicar. Os experimentos rodam na máquina, com Anvil e a telemetria da etapa 2; o 4.3 acrescenta testnets públicas.

### 4.1 Overhead da camada ✅
- Mesmas operações (leitura, transação, deploy) com a biblioteca e com viem e web3 v1 puros, sequenciais, no Anvil.
- Métrica: tempo das fases do core (`validate`, `fee`, `nonce`, `normalize`) e diferença de tempo total contra o uso direto.
- **Concluído (2026-12-16).** Protocolo, dados e resultado em `../biblioteca-avaliacao` (README e `4.1-overhead/results`): 5 rodadas por modo, cada uma num Anvil novo, e um modo sem `eth_fillTransaction` que simula nós públicos. As fases do core somam menos de 0,1 ms; a diferença vem das chamadas ao nó. Por transação: biblioteca+viem 5 chamadas, viem direto 3 no Anvil e 6 sem `eth_fillTransaction`; biblioteca+web3 4, web3 direto 7. Diferença na transação: viem +0,64 ms no Anvil e −0,57 ms sem `eth_fillTransaction`; web3 −1,26 ms e −2,17 ms. A primeira rodada achou chamadas redundantes nos adaptadores, corrigidas pela change `reduce-adapter-rpc-calls`.

### 4.2 Estudo de caso: StreamingChain-Backend ✅
- Código em `../StreamingChain-repositório` (pasta `backend`), trabalhado num branch local próprio, sem push, para manter o original intacto e o antes/depois como diff.
- Adotar a biblioteca no backend legado com o adaptador web3.js v1, rodando contra Anvil no lugar do Ganache (descontinuado) usado no original.
- Trocar para o adaptador viem sem alterar o código da aplicação.
- Métricas: linhas de código de integração antes/depois (`cloc`), arquivos alterados na adoção e na troca.
- Concluído (2026-12-16, `../biblioteca-avaliacao/4.2-estudo-caso`): valores de negócio idênticos antes/depois e entre web3 e viem; a adoção corrigiu dois bugs do original (gas do deploy e motivo do revert perdido). Integração 325 → 297 linhas, 5 arquivos na adoção; troca de adaptador em 6 linhas de 2 arquivos, controller intacto. A adoção revelou a falta de suporte a CommonJS, corrigida em `support-commonjs-consumers`.

### 4.3 Experimento multi-rede: custo e latência ✅
- Redes: **Sepolia**, mais **um Anvil** como referência sem latência de rede. Escopo reduzido em 2026-12-21: Arbitrum Sepolia e Polygon Amoy saíram, e com elas a comparação entre L1, L2 e sidechain (limitação a declarar).
- Mesmas quatro variantes do 4.1 (biblioteca+viem, biblioteca+web3, viem e web3 diretos), com a telemetria por fase.
- Concluído em 2026-12-22 (`../biblioteca-avaliacao/4.3-multirede`, tabelas em `tabelas.md`). A espera do bloco (11 a 12 s) domina e a biblioteca não aparece como mais lenta em transações nem deploys; gas idêntico nas quatro variantes. O custo muda com o adaptador: o web3 v1 usa gorjeta fixa de 2,5 gwei, e a biblioteca mantém a taxa padrão de cada um.
- Execuções, por rede, variante e sessão: 50 leituras, 20 transações e 3 deploys, com 2 de aquecimento. **3 sessões** em horários diferentes (manhã, tarde e noite; em dois dias seguidos), para a variação de carga das redes aparecer nos dados. Resumo: mediana e p95 por sessão, e faixa entre sessões.
- Custo por sessão: 88 transações e 20 deploys, com o aquecimento, cerca de 16 milhões de gas (na Sepolia o deploy mínimo custa 687 mil de gas); 0,016 ETH de teste a 1 gwei.
- Requer do usuário: uma carteira só de teste com saldo de faucet na Sepolia e a URL de RPC, ambas no `.env` da pasta de avaliação (nunca no repositório).

### 4.4 Experimento: migração por agente de IA × troca de adaptador ✅
- Entrada: a camada de integração web3 v1 do StreamingChain-Backend (a mesma do 4.2), congelada no commit `48d1809` e copiada por script para uma pasta isolada por execução.
- Tarefa pedida ao agente: migrar de web3 v1 para viem, com um prompt fixo versionado na pasta de avaliação, sem a biblioteca no contexto. O agente edita os arquivos, mas não instala pacotes nem executa código.
- Execução: **subagentes do Claude Code**, cada um com contexto novo e restrito à pasta da execução, nos modelos **Opus**, **Sonnet** e **Haiku** (versão registrada pelo próprio agente). **5 repetições** por modelo (15 migrações). Sem chave de API: o cenário é o de um desenvolvedor usando um agente de código. Em troca, temperatura e demais parâmetros não são controlados (limitação a declarar).
- Avaliação automática de cada migração, escrita e validada no código original **antes** das execuções: typecheck com o `tsconfig` do backend e casos de comportamento no Anvil — tipos de retorno, endereço com checksum gravado no banco, recibo e gas registrado, revert com motivo, transações concorrentes (nonce) e parâmetros de gas das transações (preço, limite, valor). O oráculo é o comportamento pretendido do original; os dois bugs do original encontrados no 4.2 são registrados à parte. Métricas: casos que divergem e categoria da divergência, tamanho do diff e se o código compila.
- Esforço de revisão: número de correções manuais até todos os casos passarem.
- Comparação: a troca pela biblioteca, medida no 4.2: 6 linhas em 2 arquivos (import, 3 adaptadores e 2 dependências), controller intacto.
- Executado (2026-12-16, `../biblioteca-avaliacao/4.4-migracao-ia`): sem regressão em relação ao original — Opus 4/5, Sonnet 1/5, Haiku 0/5 (uma Haiku nem carrega). Nenhuma migração recupera o motivo do revert nem resolve a concorrência. A adoção da biblioteca tem mais regressões de formato (bigint, recibo normalizado) que as boas migrações, corrige gas do deploy e revert, e falha na concorrência por falta de gas (estimativa sobre o mesmo estado, reportada como revert sem motivo). Os achados da biblioteca foram corrigidos em `handle-out-of-gas-and-fixed-gas-limit` (`out-of-gas` e limite fixo por rede); a adoção corrigida compila, passa nos três casos em que o original falha e diverge só no formato normalizado, igual em viem e web3. Correções manuais até passar: as 11 migrações com regressão ou erro de compilação igualam o original com +1 a +7 linhas (mediana 3, total +38 −28); os defeitos mais comuns, endereço sem checksum e recibo fora do formato esperado (8 de 15 cada), são o que a biblioteca normaliza por padrão, e nenhuma correção toca nas três falhas do original.

### 4.5 Comparação com bibliotecas existentes ✅
- Mesmo conjunto de operações escrito com web3.js, ethers, viem e a biblioteca; comparar código necessário.
- Levantamento de trabalhos relacionados, incluindo se já existe geração de API REST a partir da ABI.
- Roteiro único, escrito quatro vezes: (1) deploy do contrato; (2) leitura de um valor; (3) transação com espera do recibo; (4) tratamento de revert com mensagem; (5) a mesma leitura em duas redes ao mesmo tempo; (6) resultado serializado em JSON.
- Métricas: linhas de código (`cloc`) e conceitos que o programador precisa conhecer (provider, signer, ABI, conversão de bigint, nonce, espera de recibo…), contados com uma lista fixa definida antes de escrever as versões.
- Cada versão roda no Anvil e produz o mesmo JSON, para garantir que as quatro fazem a mesma coisa.
- Roteiro implementado e medido (2026-12-16, `../biblioteca-avaliacao/4.5-comparacao`): linhas/conceitos — web3 25/11, ethers 24/10, viem 33/11, biblioteca 23/9; Drift 33/11, acrescentada em 2026-12-21. Diferença pequena neste roteiro.
- Trabalhos relacionados levantados (2026-12-21, `4.5-comparacao/trabalhos-relacionados.md`): já existem REST gerado da ABI (abi2api, web3j-openapi, FireFly) e troca por adaptadores (Drift), então a contribuição está na combinação avaliada, não em cada parte. Na Drift, o erro de revert muda com o adaptador; na biblioteca, não.

**Pronto quando:** cada experimento tem protocolo, dados brutos e tabelas prontas para o artigo (sem gráficos), todos reproduzíveis com um comando. O 4.3 depende de testnets públicas; os demais rodam só na máquina.

Conferido em 2026-12-22: 4.2, 4.4 e 4.5 repetem exatamente o publicado; no 4.1 as chamadas ao nó são idênticas e os tempos mantêm o sentido das diferenças; no 4.3 as tabelas saem dos dados brutos, sem nova medição. Comandos no README da avaliação. O 4.2 e o 4.4 dependem do repositório StreamingChain (commit `48d1809`), a resolver se a avaliação for publicada.

---

## 5. Fase 2 (backlog)

Sem ordem definida; cada item vira exploração + change e é validado localmente com a suíte de conformidade.

- Eventos e subscriptions (incluindo leitura de eventos passados).
- Carteira de navegador (provedor EIP-1193, ex.: MetaMask).
- Failover entre múltiplos RPCs da mesma rede.
- Adaptador ethers (deve passar na suíte de conformidade sem mudanças nela).
- Nonce coordenado entre múltiplos processos.
- Envio de transação sem aguardar confirmação.

---

## 6. Publicação e CI ⚪

Última etapa, depois de tudo validado localmente.

- Nome da biblioteca, escopo npm e licença.
- Repositório remoto.
- CI rodando build, testes unitários e suíte de conformidade com Anvil.
- Versionamento e processo de release dos pacotes (`core`, `adapter-viem`, `adapter-web3`, `rest`).
- README raiz com instalação, exemplo mínimo e guia de troca de adaptador.

**Pronto quando:** os pacotes são publicados em versão `0.x` e o CI passa a cada push.

---

## Decisões pendentes

| Decisão | Bloqueia |
|---|---|
| Nome da biblioteca, escopo npm e licença (decidir ao chegar na etapa) | etapa 6 |
