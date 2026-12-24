// Os exemplos dos READMEs precisam ser cópia exata dos arquivos em examples/,
// que são compilados por `npm run typecheck` e executados em integration.test.ts.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const root = new URL('../../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8').replaceAll('\r\n', '\n');

for (const readme of ['README.md', 'packages/core/README.md', 'packages/adapter-viem/README.md', 'packages/adapter-web3/README.md', 'packages/rest/README.md']) {
  test(`exemplos de ${readme} estão sincronizados`, () => {
    const blocks = [...read(readme).matchAll(/```ts\n\/\/ (examples\/[\w.-]+)\n([\s\S]*?)```/g)];
    expect(blocks.length).toBeGreaterThan(0);
    for (const [, file, body] of blocks) expect(body.trimEnd()).toBe(read(file).trimEnd());
  });
}
