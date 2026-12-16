import type { ChainErrorParts } from './errors.js';
import type { RawReceipt } from './receipt.js';

export type Hex = `0x${string}`;
export type Fee = { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | { gasPrice: bigint };

/** O core sempre envia ao adaptador uma ABI de UM fragmento já resolvido (evita ambiguidade de sobrecarga). */
export interface ReadRequest {
  abi: readonly unknown[];
  address: Hex;
  functionName: string;
  args: unknown[];
  from?: Hex;
}

export interface WriteRequest {
  abi: readonly unknown[];
  address: Hex;
  functionName: string;
  args: unknown[];
  value?: bigint;
  gas: bigint;
  fee: Fee;
  nonce: number;
}

export interface DeployRequest {
  abi: readonly unknown[];
  bytecode: Hex;
  args: unknown[];
  value?: bigint;
  gas: bigint;
  fee: Fee;
  nonce: number;
}

export type EstimateRequest =
  | ({ type: 'write' } & Omit<WriteRequest, 'gas' | 'fee' | 'nonce'>)
  | ({ type: 'deploy' } & Omit<DeployRequest, 'gas' | 'fee' | 'nonce'>);

/**
 * Contrato que cada biblioteca de conexão implementa. Devolve dados BRUTOS da biblioteca;
 * normalização, gas, nonce e erros ficam no core.
 */
export interface ChainAdapter {
  /** Nome da biblioteca de conexão (ex.: 'viem', 'web3'); identifica o adaptador na telemetria. */
  readonly name: string;
  read(req: ReadRequest): Promise<unknown>;
  /** Assina e envia; devolve o hash sem esperar a inclusão em bloco (a espera é do core). */
  submitWrite(req: WriteRequest): Promise<Hex>;
  submitDeploy(req: DeployRequest): Promise<Hex>;
  /** UMA consulta ao recibo: null se ainda não minerada. Revert minerado DEVE vir como recibo, não como erro. */
  getReceipt(hash: Hex): Promise<RawReceipt | null>;
  estimateGas(req: EstimateRequest): Promise<bigint>;
  suggestFee(): Promise<Fee>;
  getPendingNonce(): Promise<number>;
  /** Endereço da chave privada configurada; undefined em rede somente leitura. */
  account(): Hex | undefined;
  toChainError(raw: unknown): ChainErrorParts;
}
