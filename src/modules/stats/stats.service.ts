import { Injectable } from '@nestjs/common';
import {
  BountyStatus,
  Network,
  SellerStatus,
  VerdictResult,
} from '../../common/constants/app.constants';
import { BountiesService } from '../bounties/bounties.service';
import { HuntersService } from '../hunters/hunters.service';
import { SellersService } from '../sellers/sellers.service';
import { SubmissionsService } from '../submissions/submissions.service';
import { VerdictsService } from '../verdicts/verdicts.service';

@Injectable()
export class StatsService {
  constructor(
    private readonly sellersService: SellersService,
    private readonly huntersService: HuntersService,
    private readonly bountiesService: BountiesService,
    private readonly submissionsService: SubmissionsService,
    private readonly verdictsService: VerdictsService,
  ) {}

  async getStats(network: Network) {
    const [
      sellers,
      patchedSellers,
      hunters,
      openBounties,
      totalBounties,
      bondLocked,
      attacks,
      reproduced,
      totalPaidOut,
    ] = await Promise.all([
      this.sellersService.count(network),
      this.sellersService.count(network, SellerStatus.PATCHED),
      this.huntersService.count(network),
      this.bountiesService.count(network, BountyStatus.OPEN),
      this.bountiesService.count(network),
      this.bountiesService.sumLockedBonds(network),
      this.submissionsService.count(network),
      this.verdictsService.count(network, VerdictResult.REPRODUCED),
      this.verdictsService.sumPayouts(network),
    ]);

    return {
      network,
      sellers,
      patchedSellers,
      hunters,
      openBounties,
      totalBounties,
      bondLocked,
      attacks,
      reproduced,
      totalPaidOut,
      disclaimer:
        'All amounts are testnet or simulated. No real funds are moved.',
    };
  }
}
