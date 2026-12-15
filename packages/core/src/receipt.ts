import { toChecksumAddress } from './checksum.js';

export interface Receipt {
  network: string;
  hash: `0x${string}`;
  status: 'success' | 'reverted';
  blockNumber: bigint;
  gasUsed: bigint;
  effectiveGasPrice: bigint;
  costWei: bigint;
  contractAddress?: `0x${string}`;
}

/** Recibo bruto das bibliotecas: viem (`status: 'success'`, bigint) ou web3 v1 (`status: boolean`, number). */
export type RawReceipt = Record<string, any>;

const big = (v: unknown) => (v === undefined || v === null ? 0n : BigInt(String(v)));

export function normalizeReceipt(raw: RawReceipt, network: string): Receipt {
  const ok = raw.status === 'success' || raw.status === true || raw.status === 1 || raw.status === '0x1' || raw.status === 1n;
  const gasUsed = big(raw.gasUsed);
  const effectiveGasPrice = big(raw.effectiveGasPrice ?? raw.gasPrice);
  const receipt: Receipt = {
    network,
    hash: String(raw.transactionHash).toLowerCase() as `0x${string}`,
    status: ok ? 'success' : 'reverted',
    blockNumber: big(raw.blockNumber),
    gasUsed,
    effectiveGasPrice,
    costWei: gasUsed * effectiveGasPrice,
  };
  if (raw.contractAddress) receipt.contractAddress = toChecksumAddress(String(raw.contractAddress));
  return receipt;
}
