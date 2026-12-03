import { Injectable, NotFoundException } from '@nestjs/common';
import {
  BountyStatus,
  EnsOwnerType,
  Network,
  PayoutStatus,
  VerdictResult,
} from '../../common/constants/app.constants';
import { roundAmount } from '../../common/utils/amount.util';
import { BountiesService } from '../bounties/bounties.service';
import { HuntersService } from '../hunters/hunters.service';
import { EnsService } from '../integrations/ens/ens.service';
import { PatchesService } from '../patches/patches.service';
import { SellersService } from '../sellers/sellers.service';
import { SubmissionsService } from '../submissions/submissions.service';
import { VerdictsService } from '../verdicts/verdicts.service';

@Injectable()
export class ProfilesService {
  constructor(
    private readonly sellersService: SellersService,
    private readonly huntersService: HuntersService,
    private readonly bountiesService: BountiesService,
    private readonly submissionsService: SubmissionsService,
    private readonly verdictsService: VerdictsService,
    private readonly patchesService: PatchesService,
    private readonly ensService: EnsService,
  ) {}

  async getSellerProfile(network: Network, sellerId: string) {
    const seller = await this.sellersService.findByIdOrFail(network, sellerId);
    const [ensRecord, bounties, patches, submissions, verdicts] =
      await Promise.all([
        this.ensService.getByOwner(network, EnsOwnerType.SELLER, sellerId),
        this.bountiesService.findBySeller(network, sellerId),
        this.patchesService.listBySeller(network, sellerId),
        this.submissionsService.list(network, { page: 1, limit: 50, sellerId }),
        this.verdictsService.listBySeller(network, sellerId),
      ]);

    const paidVerdicts = verdicts.filter(
      (verdict) =>
        verdict.result === VerdictResult.REPRODUCED &&
        verdict.payoutStatus === PayoutStatus.PAID,
    );
    const totalPaidOut = paidVerdicts.reduce(
      (sum, verdict) => sum + verdict.payoutAmount,
      0,
    );

    return {
      seller,
      ensRecord,
      bounties,
      patches,
      submissions: submissions.items,
      verdicts,
      stats: {
        totalBounties: bounties.length,
        openBounties: bounties.filter(
          (bounty) => bounty.status === BountyStatus.OPEN,
        ).length,
        totalBondLocked: roundAmount(
          bounties.reduce((sum, bounty) => sum + bounty.bondRemaining, 0),
        ),
        attacksReceived: submissions.total,
        reproducedAttacks: paidVerdicts.length,
        totalPaidOut: roundAmount(totalPaidOut),
        patchesAttempted: patches.length,
        patched: seller.status === 'PATCHED',
      },
      bountyPaidRecords: paidVerdicts.map((verdict) => ({
        verdictId: verdict.id,
        submissionId: String(verdict.submissionId),
        amount: verdict.payoutAmount,
        token: verdict.payoutToken,
        tokenAmount: verdict.payoutTokenAmount,
        txId: verdict.payoutTxId,
        settledAt: verdict.settledAt,
      })),
    };
  }

  async getHunterProfile(network: Network, hunterId: string) {
    const hunter = await this.huntersService.findByIdOrFail(network, hunterId);
    const [ensRecord, submissions, verdicts] = await Promise.all([
      this.ensService.getByOwner(network, EnsOwnerType.HUNTER, hunterId),
      this.submissionsService.list(network, { page: 1, limit: 50, hunterId }),
      this.verdictsService.listByHunter(network, hunterId),
    ]);

    if (!hunter)
      throw new NotFoundException('Hunter not found on this network.');
    const paidVerdicts = verdicts.filter(
      (verdict) => verdict.payoutStatus === PayoutStatus.PAID,
    );
    const earnings = paidVerdicts.reduce<Record<string, number>>(
      (result, verdict) => {
        const token = verdict.payoutToken ?? 'HBAR';
        result[token] = roundAmount(
          (result[token] ?? 0) + verdict.payoutTokenAmount,
        );
        return result;
      },
      {},
    );

    return {
      hunter,
      ensRecord,
      submissions: submissions.items,
      verdicts,
      stats: {
        attacksSubmitted: submissions.total,
        reproducedAttacks: paidVerdicts.length,
        earnings,
      },
    };
  }
}
