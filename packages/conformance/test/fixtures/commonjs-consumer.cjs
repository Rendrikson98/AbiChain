// Consumidor CommonJS (design C3 de support-commonjs-consumers): carrega os pacotes com require,
// como um backend legado, e imprime o resultado em JSON. Uso: node commonjs-consumer.cjs <rpc> <artefato> <chave0> <chave1>
const { readFileSync } = require('node:fs');
const core = require('@abichain/core');
const { viemAdapter } = require('@abichain/adapter-viem');
const { web3Adapter } = require('@abichain/adapter-web3');
const { createRestHandler } = require('@abichain/rest');

async function main() {
  const [rpc, artifactPath, key0, key1] = process.argv.slice(2);
  const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
  const abi = artifact.abi;
  const chain = core.createChain({
    networks: {
      viem: { adapter: viemAdapter({ rpc, privateKey: key0 }), receiptPollingMs: 20 },
      web3: { adapter: web3Adapter({ rpc, privateKey: key1 }), receiptPollingMs: 20 },
    },
  });
  const deployed = await chain.deploy({ abi, bytecode: artifact.bytecode.object, args: [5n], value: 1000n }, ['viem', 'web3']);
  const addresses = { viem: deployed.viem.value.address, web3: deployed.web3.value.address };
  const contract = chain.contract(abi, addresses);
  const counters = { viem: String(await contract.on('viem').counter()), web3: String(await contract.on('web3').counter()) };

  const handler = createRestHandler({ chain, contracts: { Conformance: { abi, addresses } } });
  const rest = await (await handler(new Request('http://localhost/web3/Conformance/counter'))).json();

  const imported = await import('@abichain/core');
  let caught;
  try { await contract.on('viem').failWithReason(); } catch (e) { caught = e; }
  console.log(JSON.stringify({
    counters,
    rest,
    sameChainError: core.ChainError === imported.ChainError,
    instanceOfImported: caught instanceof imported.ChainError,
    reason: caught && caught.reason,
  }));
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
