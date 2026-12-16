// Etapa 3: o mesmo handler REST plugado em Hono e em Express, no Anvil, com os dois adaptadores.
import type { AddressInfo } from 'node:net';
import { createChain } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';
import { web3Adapter } from '@abichain/adapter-web3';
import { createRestHandler, toNodeListener, type RestHandler } from '@abichain/rest';
import express from 'express';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { rest } from '../../../examples/rest.js';
import { ANVIL_KEYS, startAnvil, type Anvil } from '../src/anvil.js';
import { loadConformanceArtifact } from '../src/artifact.js';

const { abi, bytecode } = loadConformanceArtifact();
// Preço fixo: com EIP-1559 o baseFee muda a cada bloco e o custo variaria entre requisições.
const GAS = { maxCostWei: 10n ** 17n, gasPrice: 2_000_000_000n };
/** Campos que variam por transação ou por rede (permitido pela spec chain-adapters). */
const stable = (v: any): any => {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !['hash', 'blockNumber', 'network'].includes(k)).map(([k, x]) => [k, stable(x)]));
  return v;
};

let anvil: Anvil;
let handler: RestHandler;
let hono: (path: string, init?: RequestInit) => Promise<Response>;
let viaExpress: (path: string, init?: RequestInit) => Promise<Response>;
let close: () => void;

beforeAll(async () => {
  anvil = await startAnvil();
  const chain = createChain({
    networks: {
      viem: { adapter: viemAdapter({ rpc: anvil.rpc, privateKey: ANVIL_KEYS[0] }), gas: GAS, receiptPollingMs: 20 },
      web3: { adapter: web3Adapter({ rpc: anvil.rpc, privateKey: ANVIL_KEYS[1] }), gas: GAS, receiptPollingMs: 20 },
    },
  });
  const d: any = await chain.deploy({ abi, bytecode, args: [5n], value: 1000n }, ['viem', 'web3']);
  handler = createRestHandler({
    chain, basePath: '/api',
    contracts: { Conformance: { abi, addresses: { viem: d.viem.value.address, web3: d.web3.value.address }, write: ['increment', 'failWithReason', 'deposit'] } },
    authorize: (req) => req.headers.get('x-key') === 'ok',
  });

  const app = new Hono();
  app.all('/api/*', (c) => handler(c.req.raw));
  hono = (path, init) => app.fetch(new Request(`http://h${path}`, init)) as Promise<Response>;

  const server = express().use('/api', toNodeListener(handler)).listen(0);
  await new Promise((r) => server.once('listening', r));
  const port = (server.address() as AddressInfo).port;
  viaExpress = (path, init) => fetch(`http://127.0.0.1:${port}${path}`, init);
  close = () => server.close();
});
afterAll(async () => { close?.(); await anvil?.stop(); });

const H = { 'x-key': 'ok', 'content-type': 'application/json' };
const call = async (send: typeof hono, path: string, init?: RequestInit) => {
  const r = await send(path, init);
  return { status: r.status, body: await r.json() };
};
const requests = (net: string): [string, RequestInit][] => [
  [`/api/${net}/Conformance/getItems`, { headers: H }],
  [`/api/${net}/Conformance/echoBytes?args=${encodeURIComponent('["0xDEADBEEF"]')}`, { headers: H }],
  [`/api/${net}/Conformance/increment`, { method: 'POST', headers: H, body: '{}' }],
  [`/api/${net}/Conformance/deposit`, { method: 'POST', headers: H, body: JSON.stringify({ options: { value: '7' } }) }],
  [`/api/${net}/Conformance/failWithReason`, { method: 'POST', headers: H, body: '{}' }],
  [`/api/${net}/Conformance/increment`, { method: 'POST', headers: { 'x-key': 'errada' }, body: '{}' }],
  [`/api/${net}/Conformance/getUint`, { method: 'POST', headers: H, body: '{}' }],
];

describe('5.1 mesmo handler em Hono e Express', () => {
  test('leitura, transação, payable, revert, 403 e 405 idênticos', async () => {
    for (const net of ['viem', 'web3']) {
      for (const [path, init] of requests(net)) {
        const [a, b] = [await call(hono, path, init), await call(viaExpress, path, init)];
        expect(a.status, path).toBe(b.status);
        expect(stable(a.body), path).toStrictEqual(stable(b.body));
      }
    }
    const r = await call(hono, '/api/viem/Conformance/failWithReason', { method: 'POST', headers: H, body: '{}' });
    expect(r).toStrictEqual({ status: 422, body: { error: { kind: 'revert', reason: 'Only owner' } } });
    expect((await call(viaExpress, '/api/openapi.json')).body.openapi).toBe('3.1.0');
  });
});

describe('5.2 mesmas respostas com viem e web3 v1', () => {
  test('respostas idênticas exceto hash e blockNumber', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < requests('viem').length; i++) {
      const [pv, iv] = requests('viem')[i];
      const [pw, iw] = requests('web3')[i];
      const [v, w] = [await call(hono, pv, iv), await call(hono, pw, iw)];
      expect(v.status, pv).toBe(w.status);
      expect(stable(v.body), pv).toStrictEqual(stable(w.body));
      statuses.push(v.status);
    }
    expect(statuses).toStrictEqual([200, 200, 200, 200, 422, 403, 405]);
  });
});

describe('exemplo', () => {
  test('examples/rest.ts', async () => {
    const h = await rest(anvil.rpc, ANVIL_KEYS[2], abi, bytecode, 'segredo');
    const get = await h(new Request('http://h/api/local/Counter/counter'));
    expect(await get.json()).toStrictEqual({ result: '5' });
    const denied = await h(new Request('http://h/api/local/Counter/increment', { method: 'POST', headers: { authorization: 'Bearer outro' } }));
    expect(denied.status).toBe(403);
    const ok = await h(new Request('http://h/api/local/Counter/increment', { method: 'POST', headers: { authorization: 'Bearer segredo' } }));
    expect((await ok.json()).receipt.status).toBe('success');
    expect((await h(new Request('http://h/api/local/Counter/set', { method: 'POST' }))).status).toBe(404);
  });
});
