import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Proxy HTTP na frente do nó que conta os métodos JSON-RPC por cliente.
 * Cada cliente usa a URL `<proxy>/<tag>`; o proxy repassa o corpo sem alterar (lotes incluídos).
 * Adiciona latência: serve para contar chamadas, não para medir tempo. Usado pela suíte (design R5).
 */
export async function startRpcCounter(target: string) {
  const counts = new Map<string, Map<string, number>>();
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    const tag = decodeURIComponent((req.url ?? '/').slice(1));
    const calls = [JSON.parse(body)].flat() as { method: string }[];
    const m = counts.get(tag) ?? new Map<string, number>();
    for (const { method } of calls) m.set(method, (m.get(method) ?? 0) + 1);
    counts.set(tag, m);
    const upstream = await fetch(target, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    res.writeHead(upstream.status, { 'content-type': 'application/json' });
    res.end(await upstream.text());
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: (tag: string) => `${base}/${encodeURIComponent(tag)}`,
    /** Devolve e zera a contagem de um cliente. */
    take(tag: string): Map<string, number> {
      const m = counts.get(tag) ?? new Map<string, number>();
      counts.delete(tag);
      return m;
    },
    stop: () => new Promise<void>((r) => server.close(() => r())),
  };
}
