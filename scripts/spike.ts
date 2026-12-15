// Spike: registra as saídas BRUTAS de viem e web3.js v1 para o contrato sintético,
// lado a lado, em docs/spike-saidas-brutas.md. Uso: node scripts/spike.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, type Abi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';
import Web3 from 'web3';
import { ANVIL_KEYS, startAnvil } from '../packages/conformance/src/anvil.ts';
import { loadConformanceArtifact } from '../packages/conformance/src/artifact.ts';

const { abi, bytecode } = loadConformanceArtifact();
const anvil = await startAnvil();
const pk = ANVIL_KEYS[0];

// ---------- serialização que preserva o tipo bruto ----------
function show(v: any, depth = 0): string {
  if (depth > 6) return '…';
  if (typeof v === 'bigint') return `${v}n`;
  if (v === null || v === undefined) return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v !== 'object') return `${v} (${typeof v})`;
  const ctor = v.constructor?.name;
  if (ctor === 'BN' || (v.words && v.negative !== undefined)) return `BN(${v.toString()})`;
  if (Array.isArray(v)) return `[${v.map((x) => show(x, depth + 1)).join(', ')}]`;
  const keys = Object.keys(v);
  const inner = keys.map((k) => `${/^\d+$/.test(k) ? `'${k}'` : k}: ${show(v[k], depth + 1)}`).join(', ');
  return `${ctor && ctor !== 'Object' ? ctor : ''}{ ${inner} }`;
}

function showError(e: any): string {
  const parts: string[] = [`name=${e?.name}`];
  for (const k of ['reason', 'shortMessage', 'details', 'code', 'data']) {
    if (e?.[k] !== undefined) parts.push(`${k}=${show(e[k])}`);
  }
  if (e?.cause) parts.push(`cause.name=${e.cause.name}`, `cause.reason=${show(e.cause.reason)}`);
  if (e?.receipt) parts.push(`receipt.status=${show(e.receipt.status)}`);
  parts.push(`message=${JSON.stringify(String(e?.message).slice(0, 400))}`);
  return parts.join('<br>');
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

// ---------- viem ----------
const account = privateKeyToAccount(pk);
const pub = createPublicClient({ chain: foundry, transport: http(anvil.rpc) });
const wallet = createWalletClient({ account, chain: foundry, transport: http(anvil.rpc) });
const viemDeployHash = await wallet.deployContract({ abi: abi as Abi, bytecode, args: [5n], value: 1000n });
const viemDeployReceipt = await pub.waitForTransactionReceipt({ hash: viemDeployHash });
const viemAddr = viemDeployReceipt.contractAddress!;

// ---------- web3 v1 ----------
const web3 = new Web3(anvil.rpc);
const w3acc = web3.eth.accounts.wallet.add(pk);
const w3Deployed: any = await new web3.eth.Contract(abi as any)
  .deploy({ data: bytecode, arguments: [5] })
  .send({ from: w3acc.address, gas: 3_000_000, value: '1000' } as any)
  .on('receipt', (r: any) => { (globalThis as any).__w3DeployReceipt = r; });
const w3DeployReceipt = (globalThis as any).__w3DeployReceipt;
const w3c = new web3.eth.Contract(abi as any, w3Deployed.options.address);

async function both(viemFn: () => Promise<unknown>, w3Fn: () => Promise<unknown>) {
  const run = async (f: () => Promise<unknown>) => {
    try { return show(await f()); } catch (e) { return `**ERRO** ${showError(e)}`; }
  };
  return [await run(viemFn), await run(w3Fn)];
}

const rows: string[][] = [];
const read = (fn: string, args: any[] = [], sig?: string) =>
  both(
    () => pub.readContract({ address: viemAddr, abi: abi as Abi, functionName: fn, args }),
    () => (sig ? w3c.methods[sig] : w3c.methods[fn])(...args).call(),
  );

// leituras: todas as funções view/pure sem argumentos
for (const f of abi.filter((x: any) => x.type === 'function' && ['view', 'pure'].includes(x.stateMutability) && x.inputs.length === 0)) {
  const outs = f.outputs.map((o: any) => `${o.type}${o.name ? ' ' + o.name : ''}`).join(', ');
  rows.push([`${f.name}() → (${outs})`, ...(await read(f.name))]);
}

// leituras com entrada
const item = {
  owner: '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4', amount: 42n,
  inner: { level: 3, tag: '0x01020304' }, values: [10n, 20n],
};
rows.push(['echo(uint256,int256,address,bytes32,string,bool)', ...(await both(
  () => pub.readContract({ address: viemAddr, abi: abi as Abi, functionName: 'echo', args: [1n, -2n, '0x5b38da6a701c568545dcfcb03fcb875f56beddc4', `0x${'11'.repeat(32)}`, 'oi', true] }),
  () => w3c.methods.echo('1', '-2', '0x5b38da6a701c568545dcfcb03fcb875f56beddc4', `0x${'11'.repeat(32)}`, 'oi', true).call(),
))]);
rows.push(['echoItem(tuple)', ...(await both(
  () => pub.readContract({ address: viemAddr, abi: abi as Abi, functionName: 'echoItem', args: [item] }),
  () => w3c.methods.echoItem({ ...item, amount: '42', values: ['10', '20'] }).call(),
))]);
rows.push(['echoBytes(bytes) com "0xABCD"', ...(await both(
  () => pub.readContract({ address: viemAddr, abi: abi as Abi, functionName: 'echoBytes', args: ['0xABCD'] }),
  () => w3c.methods.echoBytes('0xABCD').call(),
))]);

// ---------- transações ----------
const txRows: string[][] = [];
const viemWrite = async (functionName: string, args: any[] = [], extra: any = {}) => {
  const hash = await wallet.writeContract({ address: viemAddr, abi: abi as Abi, functionName, args, ...extra });
  return pub.waitForTransactionReceipt({ hash });
};
// web3 v1 com carteira local NÃO estima gas sozinho (observado: "gasLimit is too low. given 0"); passamos gas explícito.
const w3Send = (m: any, extra: any = {}) => m.send({ from: w3acc.address, gas: 200_000, ...extra });

txRows.push(['deploy (recibo)', show(viemDeployReceipt), show(w3DeployReceipt)]);
txRows.push(['increment() (recibo)', ...(await both(() => viemWrite('increment'), () => w3Send(w3c.methods.increment())))]);
txRows.push(['deposit() payable value=1000', ...(await both(() => viemWrite('deposit', [], { value: 1000n }), () => w3Send(w3c.methods.deposit(), { value: '1000' })))]);
txRows.push(['mint(address,uint256) sobrecarga', ...(await both(
  () => viemWrite('mint', ['0x5B38Da6a701c568545dCfcB03FcB875f56beddC4', 3n]),
  () => w3Send(w3c.methods['mint(address,uint256)']('0x5B38Da6a701c568545dCfcB03FcB875f56beddC4', 3)),
))]);
txRows.push(['legado gasPrice=2 gwei', ...(await both(
  () => viemWrite('increment', [], { gasPrice: 2_000_000_000n }),
  () => w3Send(w3c.methods.increment(), { gasPrice: '2000000000' }),
))]);

// ---------- erros ----------
const errRows: string[][] = [];
errRows.push(['failWithReason() sem gas (falha na estimativa)', ...(await both(() => viemWrite('failWithReason'), () => w3c.methods.failWithReason().send({ from: w3acc.address })))]);
errRows.push(['estimateGas failWithReason()', ...(await both(
  () => pub.estimateContractGas({ address: viemAddr, abi: abi as Abi, functionName: 'failWithReason', account }),
  () => w3c.methods.failWithReason().estimateGas({ from: w3acc.address }),
))]);
errRows.push(['estimateGas failWithoutReason()', ...(await both(
  () => pub.estimateContractGas({ address: viemAddr, abi: abi as Abi, functionName: 'failWithoutReason', account }),
  () => w3c.methods.failWithoutReason().estimateGas({ from: w3acc.address }),
))]);
errRows.push(['saldo insuficiente (value enorme)', ...(await both(
  () => viemWrite('deposit', [], { value: 10n ** 30n, gas: 100_000n }),
  () => w3Send(w3c.methods.deposit(), { value: (10n ** 30n).toString() }),
))]);
errRows.push(['nonce desatualizado (nonce 0 já usado)', ...(await both(
  () => viemWrite('increment', [], { nonce: 0, gas: 100_000n }),
  () => w3Send(w3c.methods.increment(), { nonce: 0 }),
))]);
errRows.push(['failWithReason() gas=100000 (revert minerado)', ...(await both(() => viemWrite('failWithReason', [], { gas: 100_000n }), () => w3Send(w3c.methods.failWithReason(), { gas: 100_000 })))]);
errRows.push(['readRevert() leitura que reverte', ...(await read('readRevert'))]);
errRows.push(['função inexistente', ...(await both(
  () => pub.readContract({ address: viemAddr, abi: abi as Abi, functionName: 'nope' as any }),
  async () => (w3c.methods as any).nope().call(),
))]);
errRows.push(['RPC inacessível', ...(await both(
  () => createPublicClient({ chain: foundry, transport: http('http://127.0.0.1:1') }).readContract({ address: viemAddr, abi: abi as Abi, functionName: 'getUint' }),
  () => new new Web3('http://127.0.0.1:1').eth.Contract(abi as any, w3c.options.address).methods.getUint().call(),
))]);

// ---------- gas / fee ----------
const feeRows: string[][] = [];
feeRows.push(['estimateGas increment()', ...(await both(
  () => pub.estimateContractGas({ address: viemAddr, abi: abi as Abi, functionName: 'increment', account }),
  () => w3c.methods.increment().estimateGas({ from: w3acc.address }),
))]);
feeRows.push(['sugestão de preço', ...(await both(() => pub.estimateFeesPerGas(), async () => ({ gasPrice: await web3.eth.getGasPrice(), block: (await web3.eth.getBlock('latest')).baseFeePerGas })))]);
feeRows.push(['nonce pending', ...(await both(() => pub.getTransactionCount({ address: account.address, blockTag: 'pending' }), () => web3.eth.getTransactionCount(w3acc.address, 'pending')))]);

await anvil.stop();

const table = (title: string, data: string[][]) =>
  `## ${title}\n\n| Chamada | viem ${'2.x'} | web3.js 1.10.4 |\n|---|---|---|\n${data.map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n')}\n`;

mkdirSync('docs', { recursive: true });
writeFileSync('docs/spike-saidas-brutas.md', `# Spike: saídas brutas viem × web3.js v1

Gerado por \`node scripts/spike.ts\` contra Anvil local com o contrato sintético \`packages/conformance/contracts/Conformance.sol\`.
Notação: \`123n\` = bigint; \`BN(...)\` = instância BN.js; \`"..."\` = string; \`'0'\` = chave numérica de objeto.

${table('Leituras sem argumentos', rows.slice(0, -3))}
${table('Leituras com argumentos', rows.slice(-3))}
${table('Transações e recibos', txRows)}
${table('Erros', errRows)}
${table('Gas, preço e nonce', feeRows)}
`);
console.log('ok: docs/spike-saidas-brutas.md');
process.exit(0);
