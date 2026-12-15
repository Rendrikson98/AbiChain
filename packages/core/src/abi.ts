import type { AbiConstructor, AbiFunction, AbiParameter } from 'abitype';
import { invalidArgument } from './errors.js';

export type { AbiConstructor, AbiFunction, AbiParameter };

/** Tipo canônico de um parâmetro, expandindo tuples: `(uint256,address)[]`. */
export function canonicalType(p: AbiParameter): string {
  if (!p.type.startsWith('tuple')) return p.type;
  const comps = (p as { components?: readonly AbiParameter[] }).components ?? [];
  return `(${comps.map(canonicalType).join(',')})${p.type.slice('tuple'.length)}`;
}

export const signature = (f: AbiFunction) => `${f.name}(${f.inputs.map(canonicalType).join(',')})`;

export const isRead = (f: AbiFunction) => f.stateMutability === 'view' || f.stateMutability === 'pure';

export interface FunctionIndex {
  byName: Map<string, AbiFunction[]>;
  bySignature: Map<string, AbiFunction>;
}

export function indexFunctions(abi: readonly unknown[]): FunctionIndex {
  const byName = new Map<string, AbiFunction[]>();
  const bySignature = new Map<string, AbiFunction>();
  for (const item of abi as { type?: string }[]) {
    if (item?.type !== 'function') continue;
    const f = item as AbiFunction;
    byName.set(f.name, [...(byName.get(f.name) ?? []), f]);
    bySignature.set(signature(f), f);
  }
  return { byName, bySignature };
}

export function findConstructor(abi: readonly unknown[]): AbiConstructor | undefined {
  return (abi as { type?: string }[]).find((x) => x?.type === 'constructor') as AbiConstructor | undefined;
}

/**
 * Resolve o fragmento chamado. `argCount` inclui um possível objeto de opções no fim,
 * por isso cada sobrecarga aceita n ou n+1 argumentos.
 */
export function resolveFunction(index: FunctionIndex, name: string, args: readonly unknown[]): AbiFunction {
  const exact = index.bySignature.get(name.replace(/\s+/g, ''));
  if (exact) return exact;
  const candidates = index.byName.get(name);
  if (!candidates) throw invalidArgument(`função "${name}" não existe na ABI`);
  if (candidates.length === 1) return candidates[0];
  const hasOptions = isOptionsObject(args[args.length - 1]);
  const matches = candidates.filter(
    (f) => f.inputs.length === args.length || (hasOptions && f.inputs.length === args.length - 1),
  );
  // Preferir a sobrecarga que consome todos os argumentos sem tratar o último como opções.
  const strict = matches.filter((f) => f.inputs.length === args.length);
  const pick = strict.length === 1 ? strict : matches;
  if (pick.length === 1) return pick[0];
  const sigs = candidates.map(signature).join(', ');
  throw invalidArgument(
    pick.length === 0
      ? `nenhuma sobrecarga de "${name}" aceita ${args.length} argumento(s); assinaturas: ${sigs}`
      : `chamada ambígua de "${name}"; use a assinatura completa: ${pick.map(signature).join(', ')}`,
  );
}

export function isOptionsObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}
