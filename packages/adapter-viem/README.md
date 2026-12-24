# @abichain/adapter-viem

Adaptador [viem](https://viem.sh) v2 para [`@abichain/core`](../core). Adaptador padrão recomendado.

Instalação a partir do código: ver o [README da raiz](../../README.md#installation). A biblioteca de conexão (`viem@2`) precisa ser instalada no projeto.

`viemAdapter({ rpc, privateKey? })` — sem `privateKey` a rede é somente leitura.

```ts
// examples/quickstart.ts
import { createChain, type Hex } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';

export async function quickstart(rpc: string, privateKey: Hex, abi: readonly unknown[], bytecode: Hex) {
  const chain = createChain({
    networks: { local: { adapter: viemAdapter({ rpc, privateKey }) } },
  });

  // Deploy a partir da ABI + bytecode, com argumentos do construtor validados pela ABI.
  const { address } = await chain.deploy({ abi, bytecode, args: [5n], value: 1000n }, 'local');

  // As funções do contrato vêm da ABI: nenhuma definição manual.
  const contract = chain.contract(abi, { local: address });
  const counter = await contract.on('local').counter(); // view → bigint normalizado
  const receipt = await contract.on('local').increment(); // transação → recibo normalizado
  return { counter, receipt };
}
```

O adaptador lê com `readContract`, estima o gas com `eth_estimateGas`, sugere a taxa com `estimateFeesPerGas` (com fallback para `gasPrice` em redes sem EIP-1559) e consulta o recibo com `getTransactionReceipt`. Gas, nonce, teto de custo e normalização ficam no core, por isso o comportamento é idêntico ao do adaptador web3 (verificado pela suíte de conformidade em `packages/conformance`).

O envio assina a transação com a conta local e a manda pronta com `eth_sendRawTransaction`, sem `writeContract`/`deployContract`: com gas, taxa e nonce já definidos pelo core, o preparo do viem só refaria consultas ao nó (`eth_fillTransaction`, ou `chainId`, nonce e bloco em nós sem esse método). O `chainId` é consultado uma vez, na primeira transação ou deploy, e guardado.
