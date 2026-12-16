import { createChain } from '@abichain/core';
import { describe, expect, test } from 'vitest';
import { CONTRACT, FakeAdapter } from '../../core/test/fake-adapter.js';
import { createRestHandler, type RestHandlerOptions } from '../src/index.js';

const A = '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4';
const abi = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'pair', stateMutability: 'view', inputs: [], outputs: [{ name: 'r0', type: 'uint112' }, { name: 'r1', type: 'uint112' }] },
  { type: 'function', name: 'ping', stateMutability: 'pure', inputs: [], outputs: [] },
  { type: 'function', name: 'get', stateMutability: 'view', inputs: [{ name: 'i', type: 'uint256' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'get', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'transfer', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'n', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'burn', stateMutability: 'nonpayable', inputs: [{ name: 'n', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'deposit', stateMutability: 'payable', inputs: [], outputs: [] },
  {
    type: 'function', name: 'setItem', stateMutability: 'nonpayable', outputs: [],
    inputs: [{ name: 'item', type: 'tuple', components: [{ name: 'id', type: 'uint8' }, { name: 'tags', type: 'bytes4[2]' }] }],
  },
] as const;
const REVERT_DATA = '0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000a4f6e6c79206f776e657200000000000000000000000000000000000000000000';
const CAP = { maxCostWei: 10n ** 18n };

function setup(opts: Partial<RestHandlerOptions> & { write?: string[]; gas?: Record<string, unknown>; timeoutMs?: number } = {}) {
  const local = new FakeAdapter();
  local.reads = { balanceOf: 10n ** 30n, pair: [1n, 2n], get: 7n };
  const chain = createChain({ networks: { local: { adapter: local, gas: opts.gas ?? CAP, receiptPollingMs: 5, timeoutMs: opts.timeoutMs } } });
  const calls: unknown[] = [];
  const handler = createRestHandler({
    chain,
    contracts: { Token: { abi, addresses: { local: CONTRACT }, write: opts.write ?? ['transfer', 'deposit'] } },
    authorize: (req, call) => { calls.push(call); return req.headers.get('x-key') === 'ok'; },
    basePath: '/api',
    ...opts,
  });
  const get = (path: string, headers: Record<string, string> = {}) => handler(new Request(`http://h/api${path}`, { headers: { 'x-key': 'ok', ...headers } }));
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    handler(new Request(`http://h/api${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'x-key': 'ok', ...headers } }));
  return { local, chain, handler, get, post, calls };
}
const args = (...a: unknown[]) => `?args=${encodeURIComponent(JSON.stringify(a))}`;
const body = async (r: Response) => [r.status, await r.json()] as const;

describe('leituras', () => {
  test('leitura com argumentos e inteiro grande como string', async () => {
    const { get } = setup();
    expect(await body(await get(`/local/Token/balanceOf${args(A)}`))).toStrictEqual([200, { result: '1000000000000000000000000000000' }]);
    expect(await body(await get('/local/Token/pair'))).toStrictEqual([200, { result: { r0: '1', r1: '2' } }]);
    expect(await body(await get('/local/Token/ping'))).toStrictEqual([200, { result: null }]);
  });
  test('sobrecarga pela quantidade e pela assinatura codificada', async () => {
    const { get, local } = setup();
    expect((await get(`/local/Token/${encodeURIComponent('get(address)')}${args(A)}`)).status).toBe(200);
    expect(local.calls.at(-1)!.req.abi[0].inputs[0].type).toBe('address');
    expect((await get(`/local/Token/get${args(1)}`)).status).toBe(400); // ambígua: duas sobrecargas de 1 argumento
  });
  test('404 para rede, contrato, função e rota', async () => {
    const { get, local } = setup();
    for (const p of ['/sepolia/Token/balanceOf', '/local/Nada/balanceOf', '/local/Token/nada', '/local/Token', '/outra']) {
      expect((await get(p)).status).toBe(404);
    }
    expect((await get('/local/Token/burn')).status).toBe(404); // escrita não listada não existe
    expect((await handler404()).status).toBe(404);
    expect(local.count('read')).toBe(0);
  });
  test('405 para método errado', async () => {
    const { post, get, handler } = setup();
    const r = await post('/local/Token/balanceOf', { args: [A] });
    expect(r.status).toBe(405);
    expect(r.headers.get('allow')).toBe('GET');
    expect((await get('/local/Token/transfer')).status).toBe(405);
    expect((await handler(new Request('http://h/api/local/Token/balanceOf', { method: 'DELETE' }))).status).toBe(405);
  });
  test('400 para JSON malformado e argumento inválido sem acessar a rede', async () => {
    const { get, local } = setup();
    expect(await body(await get('/local/Token/balanceOf?args=[oops'))).toMatchObject([400, { error: { kind: 'invalid-argument' } }]);
    expect((await get(`/local/Token/balanceOf${args('0x123')}`)).status).toBe(400);
    expect((await get('/local/Token/balanceOf?args={}')).status).toBe(400);
    expect(local.count('read')).toBe(0);
  });
});

async function handler404() {
  const { handler } = setup();
  return handler(new Request('http://h/fora/local/Token/balanceOf'));
}

describe('configuração segura', () => {
  const chain = () => createChain({ networks: { local: { adapter: new FakeAdapter(), gas: CAP }, open: { adapter: new FakeAdapter() } } });
  const make = (write: string[], extra: Partial<RestHandlerOptions> = {}, addresses: Record<string, string> = { local: CONTRACT }) =>
    () => createRestHandler({ chain: chain(), contracts: { Token: { abi, addresses, write } }, authorize: () => true, ...extra });
  test('allowlist com função inexistente ou de leitura', () => {
    expect(make(['nada'])).toThrow(/"nada" não existe/);
    expect(make(['balanceOf'])).toThrow(/balanceOf\(address\)" é de leitura/);
  });
  test('escrita sem authorize', () => {
    expect(make(['transfer'], { authorize: undefined })).toThrow(/configure authorize/);
    expect(make([], { authorize: undefined })).not.toThrow(); // só leitura dispensa o hook
  });
  test('rede sem maxCostWei', () => {
    expect(make(['transfer'], {}, { local: CONTRACT, open: CONTRACT })).toThrow(/rede "open" sem maxCostWei/);
    expect(make([], {}, { open: CONTRACT })).not.toThrow();
  });
});

describe('escrita', () => {
  test('transação listada e autorizada devolve recibo serializado', async () => {
    const { post, calls } = setup();
    const [status, json] = await body(await post('/local/Token/transfer', { args: [A, '5'] }));
    expect(status).toBe(200);
    expect(json.receipt).toMatchObject({ network: 'local', status: 'success', gasUsed: '21000' });
    expect(calls.at(-1)).toStrictEqual({ network: 'local', contract: 'Token', fn: 'transfer(address,uint256)', op: 'write', args: [A, '5'] });
  });
  test('tuple aninhado no corpo', async () => {
    const { post, local } = setup({ write: ['setItem'] });
    expect((await post('/local/Token/setItem', { args: [{ id: 1, tags: ['0x01020304', '0xAABBCCDD'] }] })).status).toBe(200);
    expect(local.sent[0]).toBeDefined();
  });
  test('recusada 403 e hook que lança 500, sem transação', async () => {
    const { post, local } = setup();
    expect(await body(await post('/local/Token/transfer', { args: [A, 1] }, { 'x-key': 'errada' }))).toStrictEqual([403, { error: { kind: 'forbidden', reason: 'chamada não autorizada' } }]);
    const boom = setup({ authorize: () => { throw new Error('segredo do servidor'); } });
    const [status, json] = await body(await boom.post('/local/Token/transfer', { args: [A, 1] }));
    expect(status).toBe(500);
    expect(JSON.stringify(json)).not.toContain('segredo');
    expect(local.sent).toHaveLength(0);
    expect(boom.local.sent).toHaveLength(0);
  });
  test('authorize também protege leituras', async () => {
    const { get } = setup();
    expect((await get(`/local/Token/balanceOf${args(A)}`, { 'x-key': 'x' })).status).toBe(403);
  });
  test('cliente só pode informar value em payable', async () => {
    const { post, local } = setup();
    expect((await post('/local/Token/deposit', { options: { gasPrice: '1' } })).status).toBe(400);
    expect((await post('/local/Token/transfer', { args: [A, 1], options: { value: '1' } })).status).toBe(400);
    expect((await post('/local/Token/deposit', { options: { value: 1000 } })).status).toBe(400);
    expect((await post('/local/Token/deposit', { args: [], extra: 1 })).status).toBe(400);
    expect(local.sent).toHaveLength(0);
    expect((await post('/local/Token/deposit', { options: { value: '1000' } })).status).toBe(200);
    expect(local.sent[0].value).toBe(1000n);
  });
  test('corpo acima do limite: 413', async () => {
    const { post } = setup({ maxBodyBytes: 100 });
    expect((await post('/local/Token/transfer', { args: [A, 'x'.repeat(200)] })).status).toBe(413);
  });
});

describe('erros mapeados', () => {
  test('revert, out-of-gas e funds 422, rpc 502, timeout 504, sem causa no corpo', async () => {
    const s = setup();
    s.local.estimateError = { message: 'execution reverted', data: REVERT_DATA };
    expect(await body(await s.post('/local/Token/transfer', { args: [A, 1] }))).toStrictEqual([422, { error: { kind: 'revert', reason: 'Only owner' } }]);
    s.local.estimateError = { message: 'insufficient funds for gas * price + value' };
    expect((await body(await s.post('/local/Token/transfer', { args: [A, 1] })))[1]).toMatchObject({ error: { kind: 'funds' } });
    s.local.readError = new Error("CONNECTION ERROR: Couldn't connect to node http://10.0.0.1:8545 (detalhe interno)");
    const [status, json] = await body(await s.get(`/local/Token/balanceOf${args(A)}`));
    expect(status).toBe(502);
    expect(Object.keys(json.error)).toStrictEqual(['kind', 'reason']);
    s.local.estimateError = undefined;
    s.local.readError = undefined;
    s.local.revertMined = true;
    s.local.gasUsed = 120_000n; // estimativa 100 000 + 20%: limite inteiro consumido
    expect(await body(await s.post('/local/Token/transfer', { args: [A, 1] }))).toMatchObject([422, { error: { kind: 'out-of-gas' } }]);
    s.local.revertMined = false;
    const t = setup({ timeoutMs: 30 });
    t.local.pendingPolls = Infinity;
    expect((await t.post('/local/Token/transfer', { args: [A, 1] })).status).toBe(504);
  });
});

describe('openapi', () => {
  test('somente rotas expostas, redes e esquemas', async () => {
    const { get } = setup({ write: ['transfer', 'setItem'] });
    const [status, doc] = await body(await get('/openapi.json'));
    expect(status).toBe(200);
    expect(doc.openapi).toBe('3.1.0');
    const paths = Object.keys(doc.paths);
    expect(paths).toContain('/api/{network}/Token/balanceOf');
    expect(paths).toContain('/api/{network}/Token/get(uint256)');
    expect(paths).toContain('/api/{network}/Token/get(address)');
    expect(paths).toContain('/api/{network}/Token/transfer');
    expect(paths).not.toContain('/api/{network}/Token/burn');
    expect(paths).not.toContain('/api/{network}/Token/deposit');
    expect(doc.paths['/api/{network}/Token/balanceOf'].post).toBeUndefined();
    const transfer = doc.paths['/api/{network}/Token/transfer'].post;
    expect(transfer.parameters[0].schema.enum).toStrictEqual(['local']);
    const [to, n] = transfer.requestBody.content['application/json'].schema.properties.args.prefixItems;
    expect(to).toStrictEqual({ type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' });
    expect(n.pattern).toBe('^-?\\d+$');
    const item = doc.paths['/api/{network}/Token/setItem'].post.requestBody.content['application/json'].schema.properties.args.prefixItems[0];
    expect(item.properties.tags).toMatchObject({ type: 'array', minItems: 2, maxItems: 2, items: { pattern: '^0x[0-9a-fA-F]{8}$' } });
    // Validação estrutural: toda $ref aponta para um componente existente e toda operação tem respostas.
    const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/schemas\/(\w+)"/g)].map((m) => m[1]);
    for (const r of refs) expect(doc.components.schemas[r]).toBeDefined();
    for (const ops of Object.values<any>(doc.paths)) for (const op of Object.values<any>(ops)) expect(op.responses['200']).toBeDefined();
  });
});
