import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Chaves públicas e conhecidas das contas de teste padrão do Anvil (mnemônico "test test ... junk"). */
export const ANVIL_KEYS = [
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
  '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6',
] as const;

export interface Anvil {
  rpc: string;
  stop(): Promise<void>;
}

function anvilBin(): string {
  if (process.env.ANVIL_BIN) return process.env.ANVIL_BIN;
  const local = join(homedir(), '.foundry', 'bin', process.platform === 'win32' ? 'anvil.exe' : 'anvil');
  return existsSync(local) ? local : 'anvil';
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
  });
}

export async function rpcCall(rpc: string, method: string, params: unknown[] = []): Promise<unknown> {
  const res = await fetch(rpc, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const body = (await res.json()) as { result?: unknown; error?: { message: string } };
  if (body.error) throw new Error(body.error.message);
  return body.result;
}

/** Sobe um Anvil em porta livre e espera o RPC responder. `args` repassa flags extras (ex.: --hardfork). */
export async function startAnvil(args: string[] = []): Promise<Anvil> {
  const port = await freePort();
  const rpc = `http://127.0.0.1:${port}`;
  const proc: ChildProcess = spawn(anvilBin(), ['--port', String(port), '--silent', ...args], { stdio: 'ignore' });
  let exited = false;
  proc.on('exit', () => { exited = true; });
  const spawnError = new Promise<never>((_, reject) => proc.on('error', reject));

  const deadline = Date.now() + 15_000;
  for (;;) {
    if (exited) throw new Error(`anvil encerrou antes de responder em ${rpc}`);
    try {
      await Promise.race([rpcCall(rpc, 'eth_blockNumber'), spawnError]);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('anvil não encontrado: instale o Foundry ou defina ANVIL_BIN');
      if (Date.now() > deadline) throw new Error(`anvil não respondeu em ${rpc}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  return {
    rpc,
    stop: () =>
      new Promise<void>((resolve) => {
        if (exited) return resolve();
        proc.once('exit', () => resolve());
        proc.kill();
      }),
  };
}
