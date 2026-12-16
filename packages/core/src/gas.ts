import type { ChainAdapter, Fee } from './adapter.js';
import { ChainError } from './errors.js';
import type { CallOptions } from './validate.js';

export const DEFAULT_GAS_MARGIN = 0.2;

export interface ResolvedGas {
  gas?: bigint;
  gasMargin: number;
  price: Partial<{ maxFeePerGas: bigint; maxPriorityFeePerGas: bigint; gasPrice: bigint }>;
  maxCostWei?: bigint;
}

const hasPrice = (o: CallOptions) =>
  o.gasPrice !== undefined || o.maxFeePerGas !== undefined || o.maxPriorityFeePerGas !== undefined;

/** Precedência chamada > rede > padrão; o modelo de preço é resolvido como conjunto. */
export function resolveGas(call: CallOptions, network: CallOptions): ResolvedGas {
  const priceSrc = hasPrice(call) ? call : network;
  const price: ResolvedGas['price'] = {};
  for (const k of ['maxFeePerGas', 'maxPriorityFeePerGas', 'gasPrice'] as const) {
    if (priceSrc[k] !== undefined) price[k] = priceSrc[k];
  }
  return {
    gas: call.gas ?? network.gas,
    gasMargin: call.gasMargin ?? network.gasMargin ?? DEFAULT_GAS_MARGIN,
    price,
    maxCostWei: call.maxCostWei ?? network.maxCostWei,
  };
}

/** estimativa × (1 + margem), arredondado para cima. */
export function applyMargin(estimate: bigint, margin: number): bigint {
  const scaled = BigInt(Math.round((1 + margin) * 1_000_000));
  return (estimate * scaled + 999_999n) / 1_000_000n;
}

/** Completa o preço com a sugestão do adaptador quando a configuração é parcial ou ausente. */
export async function resolveFee(price: ResolvedGas['price'], adapter: ChainAdapter): Promise<Fee> {
  if (price.gasPrice !== undefined) return { gasPrice: price.gasPrice };
  const { maxFeePerGas, maxPriorityFeePerGas } = price;
  if (maxFeePerGas !== undefined && maxPriorityFeePerGas !== undefined) return { maxFeePerGas, maxPriorityFeePerGas };
  const suggested = await adapter.suggestFee();
  if (maxFeePerGas === undefined && maxPriorityFeePerGas === undefined) return suggested;
  const sMax = 'gasPrice' in suggested ? suggested.gasPrice : suggested.maxFeePerGas;
  const sPrio = 'gasPrice' in suggested ? suggested.gasPrice : suggested.maxPriorityFeePerGas;
  const max = maxFeePerGas ?? (sMax > maxPriorityFeePerGas! ? sMax : maxPriorityFeePerGas!);
  const prio = maxPriorityFeePerGas ?? (sPrio < max ? sPrio : max);
  return { maxFeePerGas: max, maxPriorityFeePerGas: prio };
}

export const maxPricePerGas = (fee: Fee) => ('gasPrice' in fee ? fee.gasPrice : fee.maxFeePerGas);

/** Teto: limite × preço máximo + value. Usa o preço máximo porque é o pior caso que a conta pode pagar. */
export function checkCostCap(gas: bigint, fee: Fee, value: bigint | undefined, cap: bigint | undefined): void {
  if (cap === undefined) return;
  const cost = gas * maxPricePerGas(fee) + (value ?? 0n);
  if (cost > cap) {
    throw new ChainError({ kind: 'funds', reason: `custo máximo ${cost} wei excede o teto maxCostWei ${cap} wei` });
  }
}
