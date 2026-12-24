# @abichain/adapter-web3

Adaptador [web3.js](https://github.com/ChainSafe/web3.js) **v1** para [`@abichain/core`](../core), para projetos legados. O web3.js foi arquivado pela ChainSafe em 04/03/2025; use este adaptador para adotar a biblioteca sem trocar a dependência de imediato, e depois troque para o adaptador viem.

Instalação a partir do código: ver o [README da raiz](../../README.md#installation). A biblioteca de conexão (`web3@1`) precisa ser instalada no projeto.

`web3Adapter({ rpc, privateKey? })` — a chave é registrada na carteira local do web3 (`web3.eth.accounts.wallet`); sem ela a rede é somente leitura.

## Trocando para viem

A aplicação conversa só com a biblioteca. Trocar a biblioteca de conexão é trocar o adaptador na configuração da rede; as chamadas e o formato dos resultados não mudam:

```ts
// examples/web3-to-viem.ts
import { createChain, type Chain, type Hex } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';
import { web3Adapter } from '@abichain/adapter-web3';

// Código da aplicação: só conhece a biblioteca, não sabe qual biblioteca de conexão está por baixo.
export async function app(chain: Chain, abi: readonly unknown[], address: Hex) {
  const contract = chain.contract(abi, { local: address });
  const receipt = await contract.on('local').increment({ gasPrice: 2_000_000_000n });
  const item = await contract.on('local').getItem();
  return { receipt, item };
}

// Antes: rede usando web3.js v1.
export const withWeb3 = (rpc: string, privateKey: Hex) =>
  createChain({ networks: { local: { adapter: web3Adapter({ rpc, privateKey }) } } });

// Depois: a única mudança é o adaptador na configuração da rede.
export const withViem = (rpc: string, privateKey: Hex) =>
  createChain({ networks: { local: { adapter: viemAdapter({ rpc, privateKey }) } } });
```

Depois que nenhuma rede usar mais o adaptador web3, remova `web3` e `@abichain/adapter-web3`. A adoção inicial exige reescrever uma vez as chamadas `contract.methods.x().call()/send()` para a API da biblioteca; usos do web3 fora de contratos (`web3.utils`, `eth.getBalance`…) não são cobertos.

## Compatibilidade

- Testado com `web3@1.10.4` no Node 22, 24 e 26 (LTS atual), com a suíte de conformidade completa; nenhuma incompatibilidade encontrada.
- web3 v1 com carteira local não estima gas sozinho; o core sempre envia o limite resolvido.
- Transações são assinadas com `web3.eth.accounts.signTransaction` e enviadas com `eth_sendRawTransaction` pelo provider do web3, sem `sendTransaction`: o `PromiEvent` dele mantém um laço de confirmação próprio, e a espera do recibo é feita pelo core. O `chainId` é consultado uma vez, na primeira transação ou deploy, e passado à assinatura, que assim não consulta o nó.
- Sugestão de preço segue o padrão do próprio web3 v1: prioridade 2,5 gwei e `maxFee = 2 × baseFee + prioridade` (ou `gasPrice` em redes sem EIP-1559).
- A árvore de dependências do web3 v1 tem vulnerabilidades conhecidas sem correção (`request`, `swarm-js`, `tar`…), mais um motivo para migrar para o adaptador viem.
