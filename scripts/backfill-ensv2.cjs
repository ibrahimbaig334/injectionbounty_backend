/*
 * Backfill existing ENS identities from the live API onto ENSv2.
 *
 * New registrations are written on-chain by the backend. Records created
 * before the ENSv2 writer existed only live in MongoDB, so this script reads
 * them from the public API and writes the same text records through the
 * parent's Permissioned Resolver. It is idempotent: names that already have an
 * on-chain record are skipped.
 *
 * Usage:
 *   yarn ens:backfill
 *   API_URL=http://localhost:4000/api/v1 yarn ens:backfill
 */
require('dotenv').config();
const { ethers } = require('ethers');

const API_URL = (process.env.API_URL ?? 'http://16.171.133.255:4000/api/v1').replace(/\/+$/, '');
const NETWORK = process.env.NETWORK ?? 'TESTNET';
const ETH_REGISTRY = process.env.ENS_V2_REGISTRY ?? '0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4';
const PARENT = process.env.ENS_TESTNET_PARENT ?? 'testagent.eth';

const REGISTRY_ABI = [
  'function findOwner(string label) view returns (address)',
  'function getResolver(string label) view returns (address)',
];
const RESOLVER_ABI = [
  'function setText(bytes name, string key, string value)',
  'function setAddress(bytes name, uint256 coinType, bytes addressBytes)',
  'function multicall(bytes[] calls) returns (bytes[])',
  'function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)',
  'function getRecordId(bytes32 node) view returns (uint256)',
];
const ROLE_SET_TEXT = 1n << 4n;
const ROLE_SET_ADDRESS = 1n << 0n;

async function getJson(path) {
  const res = await fetch(`${API_URL}${path}`, { headers: { 'x-network': NETWORK } });
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  const body = await res.json();
  return body.data;
}

async function main() {
  const provider = new ethers.JsonRpcProvider(process.env.ENS_TESTNET_RPC_URL);
  const wallet = new ethers.Wallet(process.env.ENS_TESTNET_PRIVATE_KEY, provider);
  const parentLabel = PARENT.split('.')[0];

  const registry = new ethers.Contract(ETH_REGISTRY, REGISTRY_ABI, provider);
  const owner = await registry.findOwner(parentLabel);
  if (owner.toLowerCase() !== wallet.address.toLowerCase()) {
    throw new Error(`Signer ${wallet.address} does not own ${PARENT} (owner ${owner}).`);
  }
  const resolverAddress = await registry.getResolver(parentLabel);
  const resolver = new ethers.Contract(resolverAddress, RESOLVER_ABI, wallet);

  const canText = await resolver.hasRootRoles(ROLE_SET_TEXT, wallet.address);
  const canAddress = await resolver.hasRootRoles(ROLE_SET_ADDRESS, wallet.address);
  if (!canText) {
    throw new Error(`Signer lacks ROLE_SET_TEXT on resolver ${resolverAddress}.`);
  }

  const agents = [];
  for (const kind of ['sellers', 'hunters']) {
    const data = await getJson(`/${kind}?limit=100`);
    for (const agent of data.items ?? []) agents.push(agent);
  }

  console.log(`Found ${agents.length} agents. Resolver ${resolverAddress}.`);

  let written = 0;
  let skipped = 0;
  for (const agent of agents) {
    if (!agent.ensSubname) continue;
    const record = await getJson(`/ens/${encodeURIComponent(agent.ensSubname)}`);
    const node = ethers.namehash(record.name);
    const existing = await resolver.getRecordId(node);
    if (existing > 0n) {
      console.log(`skip ${record.name} (record ${existing})`);
      skipped += 1;
      continue;
    }

    const dnsName = ethers.dnsEncode(record.name);
    const calls = [];
    if (canAddress && /^0x[a-fA-F0-9]{40}$/.test(record.address ?? '')) {
      calls.push(
        resolver.interface.encodeFunctionData('setAddress', [
          dnsName,
          60n,
          record.address,
        ]),
      );
    }
    for (const [key, value] of Object.entries(record.records ?? {})) {
      calls.push(
        resolver.interface.encodeFunctionData('setText', [dnsName, key, value]),
      );
    }
    if (calls.length === 0) continue;

    const tx = await resolver.multicall(calls);
    await tx.wait();
    written += 1;
    console.log(`write ${record.name}: ${tx.hash}`);
  }

  console.log(`Done. ${written} written, ${skipped} already on-chain.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
