import { ensDnsName, ensParentLabel, isSubnameOf } from './ens.util';

describe('ENS utilities', () => {
  it('extracts the top-level label of an ENSv2 .eth parent', () => {
    expect(ensParentLabel('testagent.eth')).toBe('testagent');
    expect(ensParentLabel(' TestAgent.ETH ')).toBe('testagent');
    expect(ensParentLabel('nested.testagent.eth')).toBeNull();
    expect(ensParentLabel('testagent.xyz')).toBeNull();
  });

  it('DNS-encodes a full name for ENSv2 resolver setters', () => {
    expect(ensDnsName('alice.testagent.eth')).toBe(
      '0x05616c69636509746573746167656e740365746800',
    );
  });

  it('recognises names under the configured parent', () => {
    expect(isSubnameOf('alice.testagent.eth', 'testagent.eth')).toBe(true);
    expect(isSubnameOf('alice.other.eth', 'testagent.eth')).toBe(false);
  });
});
