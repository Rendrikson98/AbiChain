# Design

## Context

O core já decide gas, taxa e nonce antes de chamar `submitWrite`/`submitDeploy` (`packages/core/src/chain.ts`, função `send`). O adaptador só precisa assinar e enviar.

Hoje, cada adaptador faz mais do que isso:
- **viem** (`packages/adapter-viem/src/index.ts`): o envio usa `writeContract`/`deployContract` com `chain: null`, e a estimativa usa `estimateContractGas`/`estimateGas`. Nos dois casos, o `prepareTransactionRequest` do viem 2.58 tenta `eth_fillTransaction` quando falta `chainId` na requisição. Num nó sem esse método, ele busca `chainId`, nonce e bloco separadamente.
- **web3** (`packages/adapter-web3/src/index.ts`): o envio já assina localmente e manda o bruto, mas `accounts.signTransaction` sem `chainId` chama `eth_chainId` a cada transação.

A motivação está na proposal.md, e o comportamento exigido, na spec `chain-adapters` desta change.

## Goals / Non-Goals

**Goals:**
- Zero chamadas ao nó além das que o core pede explicitamente: uma por estimativa, as da política de taxa, uma por envio e as consultas ao recibo. A exceção é o `chainId`, consultado uma vez.
- O mesmo comportamento em nós com e sem `eth_fillTransaction`.
- Valores, recibos e erros normalizados idênticos aos de hoje, garantidos pela suíte de conformidade atual.

**Non-Goals:**
- Mudar a política de taxa de qualquer adaptador. A diferença de uma chamada entre viem e web3 fica, e o experimento a registra.
- Agrupar chamadas em lote (JSON-RPC batch).
- Mudar a interface `ChainAdapter` ou o core.

## Decisions

### R1. `chainId` em cache por adaptador, obtido de forma preguiçosa
Cada adaptador guarda uma `Promise<number>` com o `chainId`, criada na primeira transação ou deploy. Se a consulta falhar, o cache é limpo, para a próxima operação tentar de novo e o erro seguir o fluxo normal (`toChainError`).

Alternativas:
- **Receber o `chainId` na configuração da rede:** exige um campo novo de quem usa, e um valor errado só aparece como assinatura inválida.
- **Consultar ao criar o adaptador:** faria uma chamada mesmo em redes só de leitura, e a criação passaria a ser assíncrona.

O `chainId` de uma URL de RPC não muda durante a vida do processo. Uma troca de rede por trás da mesma URL ficaria fora do modelo, e a assinatura passaria a ser rejeitada pelo nó.

### R2. viem: assinar com a conta local e enviar o bruto
`submitWrite`/`submitDeploy` passam a:
1. montar `data` com `encodeFunctionData`/`encodeDeployData`;
2. montar a transação com `chainId` (do cache), `nonce`, `gas`, `value` e os campos de taxa;
3. definir o `type` pelos campos de taxa: `eip1559` com `maxFeePerGas`, `legacy` com `gasPrice`;
4. assinar com `account.signTransaction`;
5. enviar com `pub.sendRawTransaction`.

Alternativa: continuar com `writeContract` passando `chain: { id }` para pular o `eth_fillTransaction`. Foi rejeitada porque depende de detalhe interno do `prepareTransactionRequest`, que mudou entre versões do viem 2.x. A assinatura explícita fixa exatamente o que vai ao nó, e o web3 já funciona assim.

### R3. viem: estimativa com `eth_estimateGas` direto, sem perder o motivo do revert
`estimateGas` passa a chamar `pub.request({ method: 'eth_estimateGas', params: [{ from, to, data, value }] })`, com `data` montado como em R2.

Na transação, um erro é envolvido com `getContractError(err, { abi, address, functionName, args })`, do próprio viem. Isso recria a cadeia com `ContractFunctionRevertedError`, que o `toChainError` já sabe ler. Assim, `reason: 'Only owner'` continua chegando igual. No deploy, o erro segue como hoje, classificado pela mensagem.

Alternativa: manter `estimateContractGas`. Foi rejeitada porque é o ponto que usa `eth_fillTransaction` e, sem esse método no nó, faz consultas extras.

### R4. web3: passar o `chainId` em cache para `signTransaction`
Só acrescenta `chainId` ao objeto já montado em `send`. Com `chainId`, `nonce`, `gas` e taxa presentes, `signTransaction` não consulta o nó.

### R5. Verificação por contagem de chamadas na suíte de conformidade
Entra em `packages/conformance/src` um proxy HTTP mínimo, que conta os métodos JSON-RPC por cliente: `<proxy>/<tag>`, com lotes incluídos. É o mesmo desenho do proxy da avaliação.

A suíte ganha um bloco que:
1. cria uma rede apontando para o proxy;
2. executa uma transação de aquecimento;
3. zera a contagem;
4. executa uma transação e um deploy, e confere os cenários da spec: exatamente um `eth_sendRawTransaction` por operação e nenhum `eth_chainId`, `eth_fillTransaction` ou `eth_getTransactionCount`.

Também confere que, desde a criação do adaptador, houve um único `eth_chainId`.

A suíte não fixa o número total de chamadas por operação, porque a política de taxa difere entre os adaptadores (ver Non-Goals).

Alternativa: espionar os clientes dentro dos adaptadores. Foi rejeitada porque depende da biblioteca e não pega chamadas internas dela; o proxy vê o que de fato chega ao nó.

## Risks / Trade-offs

- **[Assinatura local no viem pula validações do `writeContract`, como checar o `chainId` da conta contra o nó]** → O `chainId` vem do próprio nó (R1), e os casos atuais da suíte cobrem envio, `payable`, revert e nonce concorrente nos dois adaptadores.
- **[Formato de erro de envio muda no viem: `sendRawTransaction` em vez de `writeContract`]** → `toChainError` classifica `BaseError` pela mensagem, e os casos de nonce e saldo insuficiente da suíte confirmam o `kind`.
- **[A contagem na suíte deixa a suíte mais lenta pelo proxy]** → O proxy é usado só no bloco novo, com poucas operações.
- **[Os números do experimento 4.1 ficam desatualizados]** → A última tarefa roda de novo os dois scripts e atualiza o ROADMAP.

## Migration Plan

Não há versão publicada, então não há migração para usuários. A interface `ChainAdapter` não muda, e um adaptador de terceiros continua funcionando: só não passa nos casos novos da suíte se fizer chamadas redundantes.
