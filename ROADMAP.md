# Roadmap

Planejamento dos próximos passos do repositório. Cada etapa vira uma exploração (`openspec-explore`) seguida de uma change (`openspec-propose`). As decisões já fixadas estão em `openspec/config.yaml`; este arquivo registra apenas a ordem e o que falta decidir.

**Legenda:** ✅ concluído · 🟡 em andamento · 🟢 definido, pronto para aplicar · ⚪ a explorar

---

## Visão geral

| # | Etapa | Tipo | Depende de | Status |
|---|---|---|---|---|
| 0 | Preparação do ambiente | tarefa | — | 🟡 Foundry e git feitos; falta nome e licença |
| 1 | `add-core-multichain-adapters` | change | 0 | ✅ arquivada em 2026-12-15 |
| 2 | `add-telemetry` | change | 1 | 🟡 aplicada, falta revisar e arquivar |
| 3 | `add-abi-rest-handler` | change | 1 (2 opcional) | ⚪ |
| 4 | Publicação e CI | change | 1, 2, 3 | ⚪ |
| 5 | Avaliação para o artigo | estudo (fora da biblioteca) | 1, 2 (3 para o estudo de caso) | ⚪ |
| 6 | Fase 2 (backlog) | changes futuras | 4 | ⚪ |

---

## 0. Preparação do ambiente

- Instalar o Foundry (`anvil` e `forge`); hoje não está instalado na máquina.
- Iniciar o repositório git e definir o remoto.
- Decidir **nome da biblioteca**, **escopo npm** e **licença** (open questions do design da change 1). Não bloqueiam a change 1, mas bloqueiam a etapa 4.

**Pronto quando:** `anvil --version` e `forge --version` funcionam e o repositório tem o primeiro commit.

---

## 1. `add-core-multichain-adapters` ✅

Fundação: monorepo, cliente gerado da ABI, multi-rede (`on`/`all`), adaptadores viem e web3.js v1, normalização, erros, nonce, gas com teto de custo e suíte de conformidade. Artefatos em `openspec/changes/add-core-multichain-adapters/`.

**Atenção ao aplicar:** a primeira tarefa é o spike de saídas brutas (`docs/spike-saidas-brutas.md`). Ele valida as regras de normalização e já é material para o artigo. Divergências encontradas devem atualizar o design antes de seguir.

**Pronto quando:** a suíte de conformidade passa nos dois adaptadores e a change é arquivada.

---

## 2. `add-telemetry` 🟡

Medir automaticamente cada operação, por função e por rede. É a base do experimento de custo e latência do artigo, por isso vem antes da API REST.

**Explorar:**
- Métricas: `gasUsed`, `effectiveGasPrice`, `costWei`, latência de envio até o recibo, latência de leitura, falhas por `kind`.
- Onde os dados ficam: callback/hook por evento, agregação em memória ou exportação (JSON/CSV) — qual o mínimo que o experimento precisa.
- Custo da medição: a telemetria não pode alterar a latência que mede (comparação justa entre adaptadores).
- Se deve ser ligada por padrão ou opcional.

**Pronto quando:** um script roda N operações em duas redes e gera um arquivo com as métricas por função, rede e adaptador.

---

## 3. `add-abi-rest-handler` ⚪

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

## 4. Publicação e CI ⚪

- Nome, escopo npm e licença definidos (etapa 0).
- CI rodando build, testes unitários e suíte de conformidade com Anvil.
- Versionamento e processo de release dos três pacotes.
- README raiz com instalação, exemplo mínimo e guia de troca de adaptador.

**Pronto quando:** os pacotes são publicados em versão `0.x` e o CI passa a cada push.

---

## 5. Avaliação para o artigo ⚪

Fica fora da biblioteca (pasta ou repositório próprio, a decidir). Usa a biblioteca como dependência.

### 5.1 Estudo de caso: StreamingChain-Backend
- Adotar a biblioteca no backend legado com o adaptador web3.js v1.
- Trocar para o adaptador viem sem alterar o código da aplicação.
- Métricas: linhas de código de integração antes/depois (`cloc`), arquivos alterados na adoção e na troca.
- **Explorar:** se o projeto é atualizado no próprio repositório ou em um fork; como lidar com o Ganache (descontinuado) usado no original.

### 5.2 Experimento multi-rede: custo e latência
- Mesmo contrato em várias redes de teste, medido pela telemetria.
- **Explorar:** quais redes (ex.: Sepolia, Polygon Amoy, Arbitrum Sepolia), número de execuções, obtenção de saldo em faucets, horários das medições.

### 5.3 Experimento: migração por IA × troca de adaptador
- Pedir a uma IA a migração direta web3 v1 → viem do código legado e rodar a suíte de conformidade (ou testes equivalentes) sobre o resultado.
- Métrica: divergências de comportamento introduzidas (tipos, erros, revert), tempo e esforço de revisão.
- **Explorar:** quais modelos, prompts, número de repetições e como tornar o protocolo reprodutível.

### 5.4 Comparação com bibliotecas existentes
- Mesmo conjunto de operações escrito com web3.js, ethers, viem e a biblioteca; comparar código necessário.
- Levantamento de trabalhos relacionados, incluindo se já existe geração de API REST a partir da ABI.

**Pronto quando:** cada experimento tem protocolo, dados brutos e tabelas/gráficos prontos para o artigo.

---

## 6. Fase 2 (backlog)

Sem ordem definida; cada item será explorado quando a etapa 4 estiver concluída.

- Eventos e subscriptions (incluindo leitura de eventos passados).
- Carteira de navegador (provedor EIP-1193, ex.: MetaMask).
- Failover entre múltiplos RPCs da mesma rede.
- Adaptador ethers (deve passar na suíte de conformidade sem mudanças nela).
- Nonce coordenado entre múltiplos processos.
- Envio de transação sem aguardar confirmação.

---

## Decisões pendentes

| Decisão | Bloqueia |
|---|---|
| Nome da biblioteca, escopo npm e licença | etapa 4 |
| Modelo de segurança dos endpoints de escrita | etapa 3 |
| Formato de saída da telemetria | etapa 2 |
| Redes de teste do experimento | etapa 5.2 |
| Protocolo do experimento com IA | etapa 5.3 |
| Local do código de avaliação (pasta ou repositório) | etapa 5 |
