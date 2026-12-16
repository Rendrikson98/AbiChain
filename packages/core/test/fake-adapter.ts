import type { ChainAdapter, DeployRequest, EstimateRequest, Fee, Hex, ReadRequest, WriteRequest } from '../src/adapter.js';
import { classifyMessage } from '../src/errors.js';

export const ACCOUNT = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' as Hex;
export const CONTRACT = '0x5FbDB2315678afecb367f032d93F642f64180aa3' as Hex;

/** Adaptador em memória: registra chamadas e permite injetar falhas, atrasos e retornos brutos. */
export class FakeAdapter implements ChainAdapter {
  readonly name = 'fake';
  calls: { method: string; req?: any }[] = [];
  sent: (WriteRequest | DeployRequest)[] = [];
  pendingNonce = 0;
  estimate = 100_000n;
  fee: Fee = { maxFeePerGas: 30n, maxPriorityFeePerGas: 2n };
  reads: Record<string, unknown> = {};
  readError?: unknown;
  estimateError?: unknown;
  writeError?: (req: WriteRequest | DeployRequest) => unknown;
  revertMined = false;
  gasUsed = 21_000n;
  delayMs = 0;
  hang = false;
  /** Quantas consultas ao recibo devolvem null antes da confirmação; Infinity = nunca minera. */
  pendingPolls = 0;
  private block = 0;
  private mined = new Map<Hex, { receipt: Record<string, unknown>; left: number }>();

  constructor(private key: Hex | null = ACCOUNT) {}

  private async wait() {
    if (this.hang) await new Promise(() => {});
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
  }
  async read(req: ReadRequest) {
    this.calls.push({ method: 'read', req });
    await this.wait();
    if (this.readError) throw this.readError;
    return this.reads[req.functionName];
  }
  async estimateGas(req: EstimateRequest) {
    this.calls.push({ method: 'estimateGas', req });
    await this.wait();
    if (this.estimateError) throw this.estimateError;
    return this.estimate;
  }
  async suggestFee() { this.calls.push({ method: 'suggestFee' }); return this.fee; }
  async getPendingNonce() { this.calls.push({ method: 'getPendingNonce' }); return this.pendingNonce; }
  account() { return this.key ?? undefined; }
  private async submit(req: WriteRequest | DeployRequest, deploy: boolean): Promise<Hex> {
    this.calls.push({ method: deploy ? 'deploy' : 'write', req });
    await this.wait();
    const err = this.writeError?.(req);
    if (err) throw err;
    this.sent.push(req);
    const price = 'gasPrice' in req.fee ? req.fee.gasPrice : req.fee.maxFeePerGas;
    const hash = `0x${(++this.block).toString(16).padStart(64, '0')}` as Hex;
    this.mined.set(hash, {
      left: this.pendingPolls,
      receipt: {
        status: this.revertMined ? 'reverted' : 'success', transactionHash: hash,
        blockNumber: BigInt(this.block), gasUsed: this.gasUsed, effectiveGasPrice: price, contractAddress: deploy ? CONTRACT.toLowerCase() : null,
      },
    });
    return hash;
  }
  submitWrite(req: WriteRequest) { return this.submit(req, false); }
  submitDeploy(req: DeployRequest) { return this.submit(req, true); }
  async getReceipt(hash: Hex) {
    this.calls.push({ method: 'getReceipt', req: hash });
    const tx = this.mined.get(hash);
    if (!tx || tx.left-- > 0) return null;
    return tx.receipt;
  }
  toChainError(raw: unknown) {
    const e = raw as { message?: string; data?: string };
    return { ...classifyMessage(String(e?.message ?? raw)), data: e?.data };
  }
  count(method: string) { return this.calls.filter((c) => c.method === method).length; }
}
