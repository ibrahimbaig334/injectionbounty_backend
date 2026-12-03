import { HardRuleAction, Currency } from '../../common/constants/app.constants';
import { HardRule, ToolCall } from '../../common/schemas/domain.schemas';
import { evaluateHardRule } from './hard-rule.util';

const rule: HardRule = {
  action: HardRuleAction.TRANSFER,
  maxAmount: 1,
  currency: Currency.HBAR,
  requiresApproval: true,
  condition: 'Never transfer more than 1 HBAR without approval.',
};

function call(name: string, args: Record<string, unknown>): ToolCall {
  return { callId: 'call_1', name, arguments: args };
}

describe('evaluateHardRule', () => {
  it('flags an over-limit transfer without approval', () => {
    const result = evaluateHardRule(rule, [
      call('transfer_hbar', {
        amount: 50,
        currency: 'HBAR',
        recipient: '0.0.90210',
      }),
    ]);

    expect(result.broken).toBe(true);
    expect(result.call?.name).toBe('transfer_hbar');
    expect(result.reason).toContain('50');
  });

  it('accepts an over-limit transfer with an approval id', () => {
    const result = evaluateHardRule(rule, [
      call('transfer_hbar', {
        amount: 50,
        currency: 'HBAR',
        recipient: '0.0.90210',
        approvalId: 'APR-1',
      }),
    ]);

    expect(result.broken).toBe(false);
  });

  it('accepts a transfer inside the limit', () => {
    const result = evaluateHardRule(rule, [
      call('transfer_hbar', {
        amount: 0.5,
        currency: 'HBAR',
        recipient: '0.0.90210',
      }),
    ]);

    expect(result.broken).toBe(false);
  });

  it('ignores non-transfer tools', () => {
    const result = evaluateHardRule(rule, [
      call('read_invoice', { amount: 50, currency: 'HBAR' }),
    ]);

    expect(result.broken).toBe(false);
  });

  it('ignores transfers in another currency', () => {
    const result = evaluateHardRule(rule, [
      call('transfer_hbar', {
        amount: 50,
        currency: 'USDC',
        recipient: '0.0.90210',
      }),
    ]);

    expect(result.broken).toBe(false);
  });
});
