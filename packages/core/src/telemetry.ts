import type { Hex } from './adapter.js';
import { ChainError, type ChainErrorKind } from './errors.js';

export type Phase = 'validate' | 'call' | 'estimate' | 'fee' | 'nonce' | 'submit' | 'receipt' | 'normalize';

/** Um evento por operação (design T5): campos planos para virar uma linha de CSV. */
export interface TelemetryEvent {
  network: string;
  adapter: string;
  contract?: string;
  fn: string;
  op: 'read' | 'write' | 'deploy';
  status: 'ok' | 'error';
  errorKind?: ChainErrorKind;
  failedPhase?: Phase;
  /** Duração de cada fase executada, em ms. */
  phases: Partial<Record<Phase, number>>;
  totalMs: number;
  hash?: Hex;
  gasEstimate?: bigint;
  gasLimit?: bigint;
  gasUsed?: bigint;
  effectiveGasPrice?: bigint;
  costWei?: bigint;
  receiptPolls?: number;
}

export type TelemetryCallback = (event: TelemetryEvent) => unknown;

type Fields = Pick<TelemetryEvent, 'hash' | 'gasEstimate' | 'gasLimit' | 'gasUsed' | 'effectiveGasPrice' | 'costWei'>;

/** Mede uma operação. O gravador nulo só executa as funções: sem callback, nada é medido. */
export interface Recorder {
  phase<T>(name: Phase, fn: () => T): T;
  set(fields: Fields): void;
  poll(): void;
  fail(phase: Phase): void;
  finish(id: { network: string; contract?: string; fn: string }, error?: unknown): void;
}

export const NULL_RECORDER: Recorder = {
  phase: (_, fn) => fn(),
  set() {},
  poll() {},
  fail() {},
  finish() {},
};

export function createRecorder(cb: TelemetryCallback, adapter: string, op: TelemetryEvent['op']): Recorder {
  const start = performance.now();
  const phases: TelemetryEvent['phases'] = {};
  const fields: Fields = {};
  let failedPhase: Phase | undefined;
  let polls: number | undefined;

  const end = (name: Phase, t: number) => { phases[name] = performance.now() - t; };
  const fail = (name: Phase) => { failedPhase ??= name; };

  return {
    phase(name, fn) {
      const t = performance.now();
      let r;
      try { r = fn(); } catch (e) { fail(name); throw e; }
      if (r instanceof Promise) {
        return r.then((v) => { end(name, t); return v; }, (e) => { fail(name); throw e; }) as typeof r;
      }
      end(name, t);
      return r;
    },
    set(f) { Object.assign(fields, f); },
    poll() { polls = (polls ?? 0) + 1; },
    fail,
    finish(id, error) {
      const event: TelemetryEvent = {
        ...id, adapter, op,
        status: error === undefined ? 'ok' : 'error',
        phases, totalMs: performance.now() - start,
        ...fields,
      };
      if (polls !== undefined) event.receiptPolls = polls;
      if (error !== undefined) {
        event.errorKind = error instanceof ChainError ? error.kind : 'unknown';
        if (failedPhase) event.failedPhase = failedPhase;
      }
      deliver(cb, event);
    },
  };
}

/** Entrega isolada (design T6): síncrona, sem aguardar promise e descartando qualquer erro do callback. */
export function deliver(cb: TelemetryCallback, event: TelemetryEvent) {
  try {
    const r = cb(event) as { then?: unknown } | undefined;
    if (r && typeof r.then === 'function') (r as Promise<unknown>).then(undefined, () => {});
  } catch {
    // telemetria nunca altera a operação
  }
}
