import { describe, expect, test } from 'vitest';
import { indexFunctions, resolveFunction, signature } from '../src/abi.js';
import { ChainError } from '../src/errors.js';

const abi = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }], outputs: [] },
  { type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'n', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'set', stateMutability: 'nonpayable', inputs: [{ name: 'v', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'set', stateMutability: 'nonpayable', inputs: [{ name: 'a', type: 'address' }], outputs: [] },
  { type: 'function', name: 'echoItem', stateMutability: 'pure', inputs: [{ name: 'i', type: 'tuple[]', components: [{ name: 'x', type: 'uint256' }, { name: 'y', type: 'address' }] }], outputs: [] },
  { type: 'event', name: 'Transfer', inputs: [] },
] as const;
const idx = indexFunctions(abi);
const A = '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4';

const err = (fn: () => unknown) => { try { fn(); } catch (e) { return e as ChainError; } throw new Error('não lançou'); };

describe('resolução de funções', () => {
  test('assinatura canônica expande tuples', () => {
    expect(signature(idx.byName.get('echoItem')![0])).toBe('echoItem((uint256,address)[])');
  });
  test('função única', () => expect(resolveFunction(idx, 'balanceOf', [A]).name).toBe('balanceOf'));
  test('sobrecarga resolvida pela quantidade', () => {
    expect(signature(resolveFunction(idx, 'mint', [A, 1n]))).toBe('mint(address,uint256)');
    expect(signature(resolveFunction(idx, 'mint', [A]))).toBe('mint(address)');
  });
  test('sobrecarga com opções no fim', () => {
    expect(signature(resolveFunction(idx, 'mint', [A, 1n, { gas: 1n }]))).toBe('mint(address,uint256)');
  });
  test('ambiguidade lista as assinaturas', () => {
    const e = err(() => resolveFunction(idx, 'set', [1n]));
    expect(e.kind).toBe('invalid-argument');
    expect(e.reason).toContain('set(uint256)');
    expect(e.reason).toContain('set(address)');
  });
  test('assinatura completa', () => {
    expect(signature(resolveFunction(idx, 'set(address)', [A]))).toBe('set(address)');
  });
  test('função inexistente', () => {
    expect(err(() => resolveFunction(idx, 'nope', [])).kind).toBe('invalid-argument');
  });
});
