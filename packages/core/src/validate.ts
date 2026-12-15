import type { AbiFunction, AbiParameter } from './abi.js';
import { canonicalType, isOptionsObject, signature } from './abi.js';
import { isAddress, toChecksumAddress } from './checksum.js';
import { invalidArgument } from './errors.js';

const INT = /^(u?)int(\d*)$/;
const BYTES_N = /^bytes(\d+)$/;
const ARRAY = /^(.*)\[(\d*)\]$/;

/** Converte bigint | number seguro | string decimal em bigint, checando o intervalo do tipo. */
function toInt(value: unknown, type: string, path: string): bigint {
  const [, u, bits = ''] = INT.exec(type)!;
  const size = BigInt(bits || '256');
  let v: bigint;
  if (typeof value === 'bigint') v = value;
  else if (typeof value === 'number') {
    if (!Number.isInteger(value)) throw invalidArgument(`${path}: ${type} exige inteiro, recebeu ${value}`);
    if (!Number.isSafeInteger(value)) throw invalidArgument(`${path}: número acima de 2^53-1 perde precisão; use bigint`);
    v = BigInt(value);
  } else if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) v = BigInt(value.trim());
  else throw invalidArgument(`${path}: ${type} exige bigint, number ou string decimal`);
  const [min, max] = u ? [0n, 2n ** size - 1n] : [-(2n ** (size - 1n)), 2n ** (size - 1n) - 1n];
  if (v < min || v > max) throw invalidArgument(`${path}: ${v} fora do intervalo de ${type}`);
  return v;
}

function toBytes(value: unknown, type: string, path: string): `0x${string}` {
  if (typeof value !== 'string' || !/^0x([0-9a-fA-F]{2})*$/.test(value)) {
    throw invalidArgument(`${path}: ${type} exige hex 0x com número par de dígitos`);
  }
  const n = BYTES_N.exec(type);
  if (n && (value.length - 2) / 2 !== Number(n[1])) throw invalidArgument(`${path}: ${type} exige exatamente ${n[1]} bytes`);
  return value.toLowerCase() as `0x${string}`;
}

/** Valida um valor contra o parâmetro da ABI e devolve a forma canônica entregue ao adaptador. */
export function coerceValue(param: AbiParameter, value: unknown, path: string): unknown {
  const type = param.type;
  const arr = ARRAY.exec(type);
  if (arr) {
    if (!Array.isArray(value)) throw invalidArgument(`${path}: ${type} exige array`);
    if (arr[2] !== '' && value.length !== Number(arr[2])) throw invalidArgument(`${path}: ${type} exige ${arr[2]} itens`);
    const inner = { ...param, type: arr[1] } as AbiParameter;
    return value.map((v, i) => coerceValue(inner, v, `${path}[${i}]`));
  }
  if (type === 'tuple') {
    const comps = (param as { components: readonly AbiParameter[] }).components;
    const named = comps.every((c) => c.name);
    if (Array.isArray(value)) {
      if (value.length !== comps.length) throw invalidArgument(`${path}: tuple exige ${comps.length} campos`);
      const items = comps.map((c, i) => coerceValue(c, value[i], `${path}.${c.name || i}`));
      return named ? Object.fromEntries(comps.map((c, i) => [c.name, items[i]])) : items;
    }
    if (!named || !isOptionsObject(value)) throw invalidArgument(`${path}: tuple exige ${named ? 'objeto ou ' : ''}array`);
    const missing = comps.filter((c) => !(c.name! in value)).map((c) => c.name);
    if (missing.length) throw invalidArgument(`${path}: campos ausentes: ${missing.join(', ')}`);
    return Object.fromEntries(comps.map((c) => [c.name, coerceValue(c, value[c.name!], `${path}.${c.name}`)]));
  }
  if (INT.test(type)) return toInt(value, type, path);
  if (type === 'address') {
    if (!isAddress(value)) throw invalidArgument(`${path}: endereço inválido ${JSON.stringify(value)}`);
    return toChecksumAddress(value);
  }
  if (type === 'bool') {
    if (typeof value !== 'boolean') throw invalidArgument(`${path}: bool exige true ou false`);
    return value;
  }
  if (type === 'string') {
    if (typeof value !== 'string') throw invalidArgument(`${path}: string exige texto`);
    return value;
  }
  if (type === 'bytes' || BYTES_N.test(type)) return toBytes(value, type, path);
  throw invalidArgument(`${path}: tipo de ABI não suportado ${type}`);
}

export interface CallOptions {
  value?: bigint;
  gas?: bigint;
  gasMargin?: number;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
  gasPrice?: bigint;
  maxCostWei?: bigint;
}

const OPTION_KEYS = ['value', 'gas', 'gasMargin', 'maxFeePerGas', 'maxPriorityFeePerGas', 'gasPrice', 'maxCostWei'] as const;

/** Valida opções de gas/valor; `where` diferencia erro de chamada (invalid-argument) de rede (config). */
export function validateGasOptions(raw: Record<string, unknown>, allowed: readonly string[], fail: (r: string) => Error): CallOptions {
  const unknown = Object.keys(raw).filter((k) => !allowed.includes(k));
  if (unknown.length) throw fail(`opções desconhecidas: ${unknown.join(', ')}`);
  const out: CallOptions = {};
  for (const key of ['value', 'gas', 'maxFeePerGas', 'maxPriorityFeePerGas', 'gasPrice', 'maxCostWei'] as const) {
    if (raw[key] === undefined) continue;
    let v: bigint;
    try { v = toInt(raw[key], 'uint256', key); } catch { throw fail(`${key} exige inteiro não negativo (bigint, number seguro ou string decimal)`); }
    out[key] = v;
  }
  if (raw.gasMargin !== undefined) {
    if (typeof raw.gasMargin !== 'number' || !Number.isFinite(raw.gasMargin) || raw.gasMargin < 0) {
      throw fail('gasMargin exige número não negativo (ex.: 0.2 = 20%)');
    }
    out.gasMargin = raw.gasMargin;
  }
  if (out.gasPrice !== undefined && (out.maxFeePerGas !== undefined || out.maxPriorityFeePerGas !== undefined)) {
    throw fail('não misture gasPrice (legado) com maxFeePerGas/maxPriorityFeePerGas (EIP-1559)');
  }
  return out;
}

/** Separa argumentos e opções, validando ambos contra o fragmento da ABI. */
export function prepareCall(
  fragment: { inputs: readonly AbiParameter[]; stateMutability: string },
  args: readonly unknown[],
  label: string,
): { args: unknown[]; options: CallOptions } {
  const n = fragment.inputs.length;
  let options: CallOptions = {};
  let callArgs = args;
  if (args.length === n + 1 && isOptionsObject(args[n])) {
    options = validateGasOptions(args[n] as Record<string, unknown>, OPTION_KEYS, invalidArgument);
    callArgs = args.slice(0, n);
  } else if (args.length !== n) {
    throw invalidArgument(`${label} espera ${n} argumento(s), recebeu ${args.length}`);
  }
  if (options.value !== undefined && fragment.stateMutability !== 'payable') {
    throw invalidArgument(`${label} não é payable; value não é permitido`);
  }
  return {
    args: fragment.inputs.map((p, i) => coerceValue(p, callArgs[i], `${label} argumento ${p.name || i}`)),
    options,
  };
}

export const label = (f: AbiFunction) => signature(f);
export { canonicalType };
