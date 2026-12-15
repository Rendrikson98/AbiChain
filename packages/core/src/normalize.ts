import type { AbiParameter } from './abi.js';
import { toChecksumAddress } from './checksum.js';

const ARRAY = /^(.*)\[(\d*)\]$/;

/** Acesso posicional: arrays (viem multi-saída), Result do web3 ('0','1'…) ou objeto nomeado (struct viem). */
function at(raw: any, i: number, name: string | undefined): unknown {
  if (Array.isArray(raw) || (raw && typeof raw === 'object' && String(i) in raw)) return raw[i];
  return name ? raw?.[name] : undefined;
}

/** Normaliza um valor bruto pelo tipo declarado na ABI (regras em specs/result-normalization). */
export function normalizeValue(raw: unknown, param: AbiParameter): unknown {
  const type = param.type;
  const arr = ARRAY.exec(type);
  if (arr) {
    const inner = { ...param, type: arr[1] } as AbiParameter;
    return Array.from(raw as ArrayLike<unknown>, (v) => normalizeValue(v, inner));
  }
  if (type === 'tuple') return normalizeTuple(raw, (param as { components: readonly AbiParameter[] }).components);
  if (/^u?int\d*$/.test(type)) return BigInt(String(raw));
  if (type === 'address') return toChecksumAddress(String(raw));
  if (type === 'bool') return raw === true || raw === 'true';
  if (type === 'string') return String(raw);
  if (type.startsWith('bytes')) return String(raw).toLowerCase();
  return raw;
}

function normalizeTuple(raw: unknown, comps: readonly AbiParameter[]): unknown {
  const values = comps.map((c, i) => normalizeValue(at(raw, i, c.name), c));
  return comps.every((c) => c.name) ? Object.fromEntries(comps.map((c, i) => [c.name, values[i]])) : values;
}

/** Forma do retorno: nenhuma saída → undefined; uma → o valor; várias → regra de tuple. */
export function normalizeOutputs(raw: unknown, outputs: readonly AbiParameter[]): unknown {
  if (outputs.length === 0) return undefined;
  if (outputs.length === 1) return normalizeValue(raw, outputs[0]);
  return normalizeTuple(raw, outputs);
}
