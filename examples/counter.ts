import { ChainError, createChain, type Hex } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';

// With `as const`, function names, arguments, and return values are typed from the ABI.
const abi = [
  { type: 'function', name: 'counter', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'increment', stateMutability: 'nonpayable', inputs: [], outputs: [] },
] as const;

export async function counter(rpc: string, privateKey: Hex, address: Hex) {
  const chain = createChain({
    networks: { sepolia: { adapter: viemAdapter({ rpc, privateKey }) } },
  });
  const contract = chain.contract(abi, { sepolia: address }).on('sepolia');

  try {
    const before = await contract.counter(); // read: bigint
    const receipt = await contract.increment(); // transaction: waits for the receipt
    return { before, gasUsed: receipt.gasUsed, costWei: receipt.costWei };
  } catch (e) {
    if (e instanceof ChainError) console.error(e.kind, e.reason); // e.g. 'revert' and its reason
    throw e;
  }
}
