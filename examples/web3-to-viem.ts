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
