import { dnsEncode } from 'ethers';

/**
 * ENSv2 stores .eth names in the ETHRegistry, keyed by the top-level label.
 * This writer supports a parent such as `testagent.eth`; deeper parents would
 * need their own subregistry and are handled by the legacy ENSv1 path.
 */
export function ensParentLabel(parentName: string): string | null {
  const labels = parentName.trim().toLowerCase().split('.').filter(Boolean);
  if (labels.length !== 2 || labels[1] !== 'eth') return null;
  return labels[0];
}

/** ENSv2 resolver setters take DNS-encoded names, not namehashes. */
export function ensDnsName(name: string): string {
  return dnsEncode(name.trim().toLowerCase());
}

export function isSubnameOf(name: string, parentName: string): boolean {
  return name.trim().toLowerCase().endsWith(`.${parentName.trim().toLowerCase()}`);
}
