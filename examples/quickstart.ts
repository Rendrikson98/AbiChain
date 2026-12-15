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
