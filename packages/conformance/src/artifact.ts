import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** ABI e bytecode do contrato sintético, gerados por `forge build` em packages/conformance/out. */
export function loadConformanceArtifact(): { abi: readonly any[]; bytecode: `0x${string}` } {
  const path = fileURLToPath(new URL('../out/Conformance.sol/Conformance.json', import.meta.url));
  const json = JSON.parse(readFileSync(path, 'utf8'));
  return { abi: json.abi, bytecode: json.bytecode.object };
}
