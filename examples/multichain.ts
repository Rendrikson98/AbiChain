import { ChainError, createChain, type Hex } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';
import { web3Adapter } from '@abichain/adapter-web3';

export async function multichain(rpcA: string, rpcB: string, privateKey: Hex, abi: readonly unknown[], bytecode: Hex) {
  const chain = createChain({
    networks: {
      // Cada rede tem seu adaptador e seus padrões de gas.
      legacy: { adapter: web3Adapter({ rpc: rpcA, privateKey }), gas: { gasPrice: 2_000_000_000n } },
      modern: {
        adapter: viemAdapter({ rpc: rpcB, privateKey }),
        gas: { gasMargin: 0.3, maxFeePerGas: 4_000_000_000n, maxPriorityFeePerGas: 4_000_000_000n, maxCostWei: 10n ** 16n },
      },
    },
  });

  // Deploy nas duas redes: um resultado por rede, sem lançar se uma falhar.
  const deployed = await chain.deploy({ abi, bytecode, args: [5n] }, ['legacy', 'modern']);
  const addresses: Record<string, string> = {};
  for (const [network, result] of Object.entries(deployed)) {
    if (result.status === 'fulfilled') addresses[network] = result.value.address;
  }

  const contract = chain.contract(abi, addresses, { name: 'Conformance' });
  const reads = await contract.all().getItem(); // { legacy: {status, value}, modern: {status, value} }
  const writes = await contract.all().increment({ gasMargin: 0.5 }); // opção da chamada sobrepõe a rede

  // Teto de custo: recusa antes de enviar, sem gastar nada.
  let refused: string | undefined;
  try {
    await contract.on('modern').increment({ maxCostWei: 1n });
  } catch (e) {
    if (e instanceof ChainError) refused = e.kind; // 'funds'
  }
  return { reads, writes, refused };
}
