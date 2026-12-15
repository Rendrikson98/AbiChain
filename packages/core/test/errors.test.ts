// Mensagens e dados copiados de docs/spike-saidas-brutas.md.
import { describe, expect, test } from 'vitest';
import { ChainError, classifyMessage, decodeRevertData, REVERT_WITHOUT_REASON } from '../src/errors.js';

const ONLY_OWNER = '0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000a4f6e6c79206f776e657200000000000000000000000000000000000000000000';

describe('decodificação de revert', () => {
  test('Error(string)', () => expect(decodeRevertData(ONLY_OWNER)).toBe('Only owner'));
  test('sem dados', () => expect(decodeRevertData('0x')).toBe(REVERT_WITHOUT_REASON));
  test('Panic(uint256)', () => {
    expect(decodeRevertData('0x4e487b71' + '11'.padStart(64, '0'))).toContain('overflow');
  });
  test('formato desconhecido', () => expect(decodeRevertData('0x12345678')).toBeUndefined());
});

describe('classificação por mensagem', () => {
  const cases: [string, string, string?][] = [
    ['Returned error: execution reverted: Only owner', 'revert', 'Only owner'],
    ['Returned error: execution reverted', 'revert', REVERT_WITHOUT_REASON],
    ['The contract function "x" reverted with the following reason:\nOnly owner\n\nContract Call:', 'revert', 'Only owner'],
    ['Returned error: Insufficient funds for gas * price + value', 'funds'],
    ['Returned error: nonce too low', 'nonce'],
    ["CONNECTION ERROR: Couldn't connect to node http://127.0.0.1:1.", 'rpc'],
    ['HTTP request failed.', 'rpc'],
    ['request timed out', 'timeout'],
    ['algo estranho', 'unknown'],
  ];
  for (const [msg, kind, reason] of cases) {
    test(`${kind}: ${msg.slice(0, 40)}`, () => {
      const r = classifyMessage(msg);
      expect(r.kind).toBe(kind);
      if (reason) expect(r.reason).toBe(reason);
    });
  }
});

describe('ChainError', () => {
  test('carrega contexto e causa', () => {
    const cause = new Error('original');
    const e = new ChainError({ kind: 'unknown', reason: 'x', network: 'local', contract: 'Token', fn: 'f()', cause });
    expect(e).toBeInstanceOf(Error);
    expect(e.cause).toBe(cause);
    expect(e.message).toBe('[local] Token.f(): unknown: x');
  });
  test('todos os kinds são aceitos', () => {
    for (const kind of ['revert', 'rpc', 'funds', 'nonce', 'timeout', 'invalid-argument', 'config', 'unknown'] as const) {
      expect(new ChainError({ kind, reason: 'r' }).kind).toBe(kind);
    }
  });
});
