// Entradas brutas copiadas de docs/spike-saidas-brutas.md (viem 2.58.13 × web3.js 1.10.4).
import { describe, expect, test } from 'vitest';
import type { AbiParameter } from 'abitype';
import { normalizeOutputs } from '../src/normalize.js';
import { normalizeReceipt } from '../src/receipt.js';

const A = '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4';
const o = (type: string, name = '', extra: object = {}) => ({ name, type, ...extra }) as AbiParameter;
const web3Result = (vals: unknown[], names: string[] = []) => {
  const r: Record<string, unknown> = {};
  vals.forEach((v, i) => { r[i] = v; if (names[i]) r[names[i]] = v; });
  return r;
};
const inner = o('tuple', 'inner', { components: [o('uint8', 'level'), o('bytes4', 'tag')] });
const item = o('tuple', 'item', { components: [o('address', 'owner'), o('uint256', 'amount'), inner, o('uint256[]', 'values')] });
const expectedItem = { owner: A, amount: 42n, inner: { level: 3n, tag: '0x01020304' }, values: [10n, 20n] };

const cases: [string, AbiParameter[], unknown, unknown, unknown][] = [
  ['uint256 grande', [o('uint256')], 10n ** 30n, '1000000000000000000000000000000', 10n ** 30n],
  ['uint8 (number no viem)', [o('uint8')], 255, '255', 255n],
  ['int256 negativo', [o('int256')], -5n, '-5', -5n],
  ['int8 negativo', [o('int8')], -128, '-128', -128n],
  ['enum como uint8', [o('uint8')], 2, '2', 2n],
  ['address', [o('address')], A, A, A],
  ['address minúsculo vira checksum', [o('address')], A.toLowerCase(), A.toLowerCase(), A],
  ['bool', [o('bool')], true, true, true],
  ['string', [o('string')], 'hello', 'hello', 'hello'],
  ['bytes', [o('bytes')], '0xdeadbeef', '0xdeadbeef', '0xdeadbeef'],
  ['bytes4 maiúsculo', [o('bytes4')], '0xABCDEF01', '0xabcdef01', '0xabcdef01'],
  ['uint256[]', [o('uint256[]', 'a')], [1n, 2n, 3n], ['1', '2', '3'], [1n, 2n, 3n]],
  ['array vazio', [o('uint256[]')], [], [], []],
  ['address[2]', [o('address[2]', 'a')], [A, A], [A, A], [A, A]],
  ['saídas nomeadas', [o('uint112', 'reserve0'), o('uint112', 'reserve1')], [100n, 200n], web3Result(['100', '200'], ['reserve0', 'reserve1']), { reserve0: 100n, reserve1: 200n }],
  ['saídas sem nome', [o('uint256'), o('bool')], [7n, true], web3Result(['7', true]), [7n, true]],
  ['saídas parcialmente nomeadas', [o('uint256', 'total'), o('bool')], [9n, false], web3Result(['9', false], ['total']), [9n, false]],
  ['struct aninhado', [item], { owner: A, amount: 42n, inner: { level: 3, tag: '0x01020304' }, values: [10n, 20n] }, [A, '42', ['3', '0x01020304'], ['10', '20']], expectedItem],
  ['array de structs', [o('tuple[]', 'items', { components: item.type === 'tuple' ? (item as any).components : [] })],
    [{ owner: A, amount: 42n, inner: { level: 3, tag: '0x01020304' }, values: [10n, 20n] }],
    [[A, '42', ['3', '0x01020304'], ['10', '20']]], [expectedItem]],
  ['sem saída', [], undefined, web3Result([]), undefined],
];

describe('normalização: viem e web3 v1 produzem a mesma saída', () => {
  for (const [name, outputs, viemRaw, web3Raw, expected] of cases) {
    test(name, () => {
      expect(normalizeOutputs(viemRaw, outputs)).toStrictEqual(expected);
      expect(normalizeOutputs(web3Raw, outputs)).toStrictEqual(expected);
    });
  }
});

describe('recibo normalizado', () => {
  const viemRaw = {
    type: 'eip1559', status: 'success', transactionHash: '0xCC67', blockNumber: 3n, gasUsed: 26485n,
    effectiveGasPrice: 1793989543n, contractAddress: null,
  };
  const web3Raw = {
    type: '0x2', status: true, transactionHash: '0xcc67', blockNumber: 3, gasUsed: 26485,
    effectiveGasPrice: 1793989543, contractAddress: null,
  };
  test('mesmo formato a partir das duas bibliotecas', () => {
    const expected = {
      network: 'local', hash: '0xcc67', status: 'success', blockNumber: 3n, gasUsed: 26485n,
      effectiveGasPrice: 1793989543n, costWei: 26485n * 1793989543n,
    };
    expect(normalizeReceipt(viemRaw, 'local')).toStrictEqual(expected);
    expect(normalizeReceipt(web3Raw, 'local')).toStrictEqual(expected);
  });
  test('deploy inclui contractAddress em checksum', () => {
    const r = normalizeReceipt({ ...viemRaw, contractAddress: A.toLowerCase() }, 'local');
    expect(r.contractAddress).toBe(A);
  });
  test('status revertido', () => {
    expect(normalizeReceipt({ ...web3Raw, status: false }, 'local').status).toBe('reverted');
    expect(normalizeReceipt({ ...viemRaw, status: 'reverted' }, 'local').status).toBe('reverted');
  });
});
