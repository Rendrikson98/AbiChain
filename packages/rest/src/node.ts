import type { IncomingMessage, ServerResponse } from 'node:http';
import type { RestHandler } from './handler.js';

/**
 * Ponte para node:http e Express (design R7): converte a requisição Node em `Request` e escreve a `Response`.
 * Lê o corpo em buffer até `maxBodyBytes`; acima disso responde 413 sem chamar o handler.
 */
export function toNodeListener(handler: RestHandler, { maxBodyBytes = 65_536 } = {}) {
  return (req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      try {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += (chunk as Buffer).length;
          if (size > maxBodyBytes) {
            res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: { kind: 'invalid-argument', reason: `corpo acima de ${maxBodyBytes} bytes` } }));
            return;
          }
          chunks.push(chunk as Buffer);
        }
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
        }
        const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
        // Express monta o app em subcaminho e reescreve req.url; originalUrl preserva o caminho completo.
        const path = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '/';
        const request = new Request(new URL(path, `http://${req.headers.host ?? 'localhost'}`), {
          method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined,
        });
        const response = await handler(request);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: { kind: 'unknown', reason: 'erro interno' } }));
      }
    })();
  };
}
