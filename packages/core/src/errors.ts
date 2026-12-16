import { hexToBytes } from '@noble/hashes/utils.js';

export type ChainErrorKind =
  | 'revert' | 'out-of-gas' | 'rpc' | 'funds' | 'nonce' | 'timeout' | 'invalid-argument' | 'config' | 'unknown';

export interface ChainErrorParts {
  kind: ChainErrorKind;
  reason: string;
  /** Dados de revert ABI-encoded, quando a biblioteca os expõe. */
  data?: string;
}

/** Único tipo de erro lançado pela biblioteca, igual para qualquer adaptador. */
export class ChainError extends Error {
  readonly kind: ChainErrorKind;
  readonly reason: string;
  readonly network?: string;
  readonly contract?: string;
  readonly fn?: string;
  override readonly cause?: unknown;

  constructor(p: { kind: ChainErrorKind; reason: string; network?: string; contract?: string; fn?: string; cause?: unknown }) {
    const where = [p.network && `[${p.network}]`, [p.contract, p.fn].filter(Boolean).join('.')].filter(Boolean).join(' ');
    super(`${where ? where + ': ' : ''}${p.kind}: ${p.reason}`);
    this.name = 'ChainError';
    this.kind = p.kind;
    this.reason = p.reason;
    this.network = p.network;
    this.contract = p.contract;
    this.fn = p.fn;
    this.cause = p.cause;
  }
}

export const invalidArgument = (reason: string) => new ChainError({ kind: 'invalid-argument', reason });
export const configError = (reason: string) => new ChainError({ kind: 'config', reason });

export const REVERT_WITHOUT_REASON = 'revert sem motivo';

const PANIC_CODES: Record<number, string> = {
  0x01: 'assert falhou', 0x11: 'overflow/underflow aritmético', 0x12: 'divisão por zero',
  0x21: 'enum inválido', 0x22: 'storage mal codificado', 0x31: 'pop em array vazio',
  0x32: 'índice fora do array', 0x41: 'memória excessiva', 0x51: 'função interna inválida',
};

/** Decodifica `Error(string)` e `Panic(uint256)`; devolve undefined para outros formatos. */
export function decodeRevertData(data: string | undefined | null): string | undefined {
  if (typeof data !== 'string' || !data.startsWith('0x')) return undefined;
  const hex = data.slice(2).toLowerCase();
  if (hex === '') return REVERT_WITHOUT_REASON;
  if (hex.startsWith('08c379a0') && hex.length >= 8 + 128) {
    const len = Number(BigInt('0x' + hex.slice(8 + 64, 8 + 128)));
    const bytes = hex.slice(8 + 128, 8 + 128 + len * 2);
    return new TextDecoder().decode(hexToBytes(bytes));
  }
  if (hex.startsWith('4e487b71') && hex.length >= 8 + 64) {
    const code = Number(BigInt('0x' + hex.slice(8, 8 + 64)));
    return `panic 0x${code.toString(16)}: ${PANIC_CODES[code] ?? 'código desconhecido'}`;
  }
  return undefined;
}

/**
 * Classifica um erro pela mensagem. Padrões observados no spike para viem e web3.js v1
 * (docs/spike-saidas-brutas.md); usado pelos adaptadores em toChainError.
 */
export function classifyMessage(message: string): ChainErrorParts {
  const m = message.toLowerCase();
  if (/insufficient funds/.test(m)) return { kind: 'funds', reason: 'saldo insuficiente para gas * preço + valor' };
  if (/nonce too low|nonce too high|replacement transaction|already known/.test(m)) return { kind: 'nonce', reason: 'nonce desatualizado' };
  const rev = /execution reverted(?::\s*(.+))?/.exec(message) ?? /reverted with the following reason:\s*\n?(.+)/.exec(message);
  if (rev) return { kind: 'revert', reason: rev[1]?.split('\n')[0].trim() || REVERT_WITHOUT_REASON };
  if (/reverted/.test(m)) return { kind: 'revert', reason: REVERT_WITHOUT_REASON };
  if (/econnrefused|connection error|fetch failed|http request failed|socket|enotfound|timeout|timed out/.test(m)) {
    return { kind: /timeout|timed out/.test(m) ? 'timeout' : 'rpc', reason: message.split('\n')[0] };
  }
  return { kind: 'unknown', reason: message.split('\n')[0] || 'erro desconhecido' };
}
