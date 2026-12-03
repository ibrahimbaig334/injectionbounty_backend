import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  Currency,
  IntegrationMode,
  SWAP_RATES,
} from '../../../common/constants/app.constants';
import { roundAmount } from '../../../common/utils/amount.util';
import { SwapResult } from '../../../common/schemas/domain.schemas';

@Injectable()
export class UniswapService {
  getStatus(): Record<string, unknown> {
    return {
      mode: IntegrationMode.SIMULATED,
      note: 'Swaps use a fixed simulated rate table. No liquidity is touched.',
      pairs: SWAP_RATES,
    };
  }

  quote(fromToken: Currency, toToken: Currency, amount: number): number {
    if (fromToken === toToken) return roundAmount(amount);
    const rate = SWAP_RATES[`${fromToken}:${toToken}`];
    if (!rate) {
      throw new BadRequestException(
        `No simulated swap route for ${fromToken} to ${toToken}.`,
      );
    }
    return roundAmount(amount * rate);
  }

  simulateSwap(
    fromToken: Currency,
    toToken: Currency,
    amount: number,
  ): SwapResult {
    const outputAmount = this.quote(fromToken, toToken, amount);
    return {
      mode: IntegrationMode.SIMULATED,
      fromToken,
      toToken,
      inputAmount: roundAmount(amount),
      outputAmount,
      rate: fromToken === toToken ? 1 : outputAmount / amount,
      txId: `sim-uniswap-${randomUUID()}`,
      note: 'Simulated Uniswap-style swap. No real liquidity or funds were used.',
    };
  }
}
