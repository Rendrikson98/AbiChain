import { createChain, type Hex, type TelemetryEvent } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';

const COLUMNS = ['network', 'adapter', 'fn', 'op', 'status', 'errorKind', 'failedPhase', 'totalMs', 'gasEstimate', 'gasLimit', 'gasUsed', 'costWei', 'receiptPolls'] as const;
const PHASES = ['validate', 'call', 'estimate', 'fee', 'nonce', 'submit', 'receipt', 'normalize'] as const;

export async function telemetry(rpc: string, privateKey: Hex, abi: readonly unknown[], bytecode: Hex) {
  // Uma linha de CSV por operação; a biblioteca só emite, gravar é com a aplicação.
  const rows = [[...COLUMNS, ...PHASES].join(',')];
  const onTelemetry = (e: TelemetryEvent) => {
    rows.push([...COLUMNS.map((k) => e[k] ?? ''), ...PHASES.map((p) => e.phases[p] ?? '')].join(','));
  };

  const chain = createChain({
    networks: { local: { adapter: viemAdapter({ rpc, privateKey }), receiptPollingMs: 50 } },
    onTelemetry,
  });
  const { address } = await chain.deploy({ abi, bytecode, args: [5n] }, 'local');
  const contract = chain.contract(abi, { local: address });
  await contract.on('local').counter();
  await contract.on('local').increment();
  return rows.join('\n');
}
