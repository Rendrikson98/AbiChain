/** Saídas esperadas ÚNICAS: todo adaptador precisa produzir exatamente estes valores normalizados. */
export const ADDR_A = '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4';
export const ADDR_B = '0xAb8483F64d9C6d1EcF9b849Ae677dD3315835cb2';
export const OWNER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'; // conta 0 do Anvil

const item = (amount: bigint) => ({
  owner: ADDR_A, amount, inner: { level: 3n, tag: '0x01020304' }, values: [10n, 20n],
});

/** Leituras sem argumentos logo após o deploy com `start = 5` e `value = 1000`. */
export const EXPECTED_READS: Record<string, unknown> = {
  getUint: 10n ** 30n,
  getSmallUint: 255n,
  getInt: -5n,
  getSmallInt: -128n,
  getAddress: ADDR_A,
  getBool: true,
  getString: 'hello',
  getBytes: '0xdeadbeef',
  getBytes32: '0xbf894a33bf26d2a278d6f895cebf7918ae9731efcd3e998438c8f0c421597e63',
  getBytes4: '0xabcdef01',
  getEnum: 2n,
  getUintArray: [1n, 2n, 3n],
  getFixedArray: [ADDR_A, ADDR_B],
  getEmptyArray: [],
  getNamedOutputs: { reserve0: 100n, reserve1: 200n },
  getUnnamedOutputs: [7n, true],
  getMixedOutputs: [9n, false],
  getItem: item(42n),
  getItems: [item(42n), item(43n)],
  noOutput: undefined,
  owner: OWNER,
  counter: 5n,
  initialValue: 1000n,
  contractBalance: 1000n,
  lastAddress: '0x0000000000000000000000000000000000000000',
};

export const EXPECTED_ECHO = [1n, -2n, ADDR_A, `0x${'11'.repeat(32)}`, 'oi', true];
export const EXPECTED_ITEM = item(42n);
export const RECEIPT_KEYS = ['blockNumber', 'costWei', 'effectiveGasPrice', 'gasUsed', 'hash', 'network', 'status'];
