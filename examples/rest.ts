import { timingSafeEqual } from 'node:crypto';
import { createChain, type Hex } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';
import { createRestHandler } from '@abichain/rest';

export async function rest(rpc: string, privateKey: Hex, abi: readonly unknown[], bytecode: Hex, apiKey: string) {
  const chain = createChain({
    networks: {
      // Escrita por HTTP exige teto de custo na rede: limita o dano de cada transação.
      local: { adapter: viemAdapter({ rpc, privateKey }), gas: { maxCostWei: 10n ** 16n }, receiptPollingMs: 50 },
    },
  });
  const { address } = await chain.deploy({ abi, bytecode, args: [5n] }, 'local');

  const expected = Buffer.from(`Bearer ${apiKey}`);
  return createRestHandler({
    chain,
    basePath: '/api',
    // Leituras view/pure são expostas; escrita só para o que estiver listado aqui.
    contracts: { Counter: { abi, addresses: { local: address }, write: ['increment'] } },
    // Autenticação é da aplicação: aqui, uma chave comparada em tempo constante.
    authorize: (request, call) => {
      if (call.op === 'read') return true;
      const got = Buffer.from(request.headers.get('authorization') ?? '');
      return got.length === expected.length && timingSafeEqual(got, expected);
    },
  });
}
