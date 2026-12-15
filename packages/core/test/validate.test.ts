import { describe, expect, test } from 'vitest';
import type { AbiParameter } from 'abitype';
import { coerceValue, prepareCall } from '../src/validate.js';
import { ChainError } from '../src/errors.js';

const A = '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4';
const p = (type: string, extra: object = {}) => ({ name: 'x', type, ...extra }) as AbiParameter;
const err = (fn: () => unknown) => { try { fn(); } catch (e) { return e as ChainError; } throw new Error('não lançou'); };

const transfer = { stateMutability: 'nonpayable', inputs: [p('address'), p('uint256')] };
const deposit = { stateMutability: 'payable', inputs: [] as AbiParameter[] };

describe('validação de argumentos', () => {
  test('quantidade incorreta indica a assinatura', () => {
    const e = err(() => prepareCall(transfer, [A], 'transfer(address,uint256)'));
    expect(e.kind).toBe('invalid-argument');
    expect(e.reason).toContain('transfer(address,uint256)');
  });
  test('endereço inválido', () => expect(err(() => coerceValue(p('address'), '0x123', 'a')).kind).toBe('invalid-argument'));
  test('checksum misto incorreto é rejeitado', () => {
    expect(err(() => coerceValue(p('address'), A.replace('B38', 'b38'), 'a')).kind).toBe('invalid-argument');
  });
  test('endereço minúsculo vira checksum', () => expect(coerceValue(p('address'), A.toLowerCase(), 'a')).toBe(A));
  test('inteiros aceitam bigint, number seguro e string decimal', () => {
    expect(coerceValue(p('uint256'), 5n, 'a')).toBe(5n);
    expect(coerceValue(p('uint256'), 5, 'a')).toBe(5n);
    expect(coerceValue(p('int256'), '-5', 'a')).toBe(-5n);
  });
  test('number inseguro recomenda bigint', () => {
    const e = err(() => coerceValue(p('uint256'), 2 ** 53, 'a'));
    expect(e.kind).toBe('invalid-argument');
    expect(e.reason).toContain('bigint');
  });
  test('intervalo do tipo', () => {
    expect(err(() => coerceValue(p('uint8'), 256n, 'a')).kind).toBe('invalid-argument');
    expect(err(() => coerceValue(p('int8'), -129n, 'a')).kind).toBe('invalid-argument');
    expect(err(() => coerceValue(p('uint256'), -1n, 'a')).kind).toBe('invalid-argument');
  });
  test('bytes e bytesN', () => {
    expect(coerceValue(p('bytes'), '0xABCD', 'a')).toBe('0xabcd');
    expect(err(() => coerceValue(p('bytes4'), '0xabcd', 'a')).kind).toBe('invalid-argument');
    expect(err(() => coerceValue(p('bytes'), '0xabc', 'a')).kind).toBe('invalid-argument');
  });
  test('arrays fixos e dinâmicos', () => {
    expect(coerceValue(p('uint256[]'), [1, '2'], 'a')).toEqual([1n, 2n]);
    expect(err(() => coerceValue(p('address[2]'), [A], 'a')).kind).toBe('invalid-argument');
  });
  test('tuple aceita objeto ou array e devolve objeto nomeado', () => {
    const t = p('tuple', { components: [{ name: 'owner', type: 'address' }, { name: 'n', type: 'uint256' }] });
    expect(coerceValue(t, { owner: A, n: 1 }, 'a')).toEqual({ owner: A, n: 1n });
    expect(coerceValue(t, [A, 1], 'a')).toEqual({ owner: A, n: 1n });
    expect(err(() => coerceValue(t, { owner: A }, 'a')).reason).toContain('n');
  });
});

describe('opções da chamada', () => {
  test('argumento extra vira opções', () => {
    expect(prepareCall(transfer, [A, 1n, { gas: 100000n }], 't').options).toEqual({ gas: 100000n });
  });
  test('value em função payable', () => {
    expect(prepareCall(deposit, [{ value: 1000n }], 'd').options.value).toBe(1000n);
  });
  test('value em função não payable', () => {
    expect(err(() => prepareCall(transfer, [A, 1n, { value: 1n }], 't')).kind).toBe('invalid-argument');
  });
  test('gasMargin negativa', () => {
    expect(err(() => prepareCall(transfer, [A, 1n, { gasMargin: -0.1 }], 't')).kind).toBe('invalid-argument');
  });
  test('modelos de preço misturados', () => {
    expect(err(() => prepareCall(transfer, [A, 1n, { gasPrice: 1n, maxFeePerGas: 2n }], 't')).kind).toBe('invalid-argument');
  });
  test('opção desconhecida', () => {
    expect(err(() => prepareCall(transfer, [A, 1n, { gaz: 1n }], 't')).kind).toBe('invalid-argument');
  });
});
