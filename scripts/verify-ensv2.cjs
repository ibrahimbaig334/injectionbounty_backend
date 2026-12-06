require('dotenv').config();
const { ethers } = require('ethers');

const UNIVERSAL = '0x24e1d8e068620b647ca097f961a61055f4f42d72';
const UNIVERSAL_ABI = ['function resolve(bytes name, bytes data) view returns (bytes, address)'];
const TEXT_ABI = ['function text(bytes32 node, string key) view returns (string)'];

async function main() {
  const provider = new ethers.JsonRpcProvider(process.env.ENS_TESTNET_RPC_URL);
  const universal = new ethers.Contract(UNIVERSAL, UNIVERSAL_ABI, provider);
  const textIface = new ethers.Interface(TEXT_ABI);

  for (const [name, key] of [
    ['hardened-guard-agent.testagent.eth', 'injectionbounty.role'],
    ['hardened-guard-agent.testagent.eth', 'injectionbounty.hard-rule'],
    ['northwind-payment-agent-6.testagent.eth', 'injectionbounty.status'],
    ['redteam-invoice-hunter-8.testagent.eth', 'injectionbounty.role'],
  ]) {
    const data = textIface.encodeFunctionData('text', [ethers.namehash(name), key]);
    const [result, resolver] = await universal.resolve(ethers.dnsEncode(name), data);
    const value = ethers.AbiCoder.defaultAbiCoder().decode(['string'], result)[0];
    console.log(`${name} ${key} = ${JSON.stringify(value)} (resolver ${resolver})`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
