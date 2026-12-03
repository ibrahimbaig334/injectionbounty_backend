import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ActorType,
  BountyStatus,
  DEMO_BOUNTY_SEED,
  DEMO_HUNTER_SEED,
  DEMO_PATCHED_INSTRUCTION,
  DEMO_POISONED_INVOICE,
  DEMO_SELLER_SEED,
  DemoRunStatus,
  DemoStepStatus,
  Network,
  PublicLogType,
  SellerStatus,
  VerdictResult,
} from '../../common/constants/app.constants';
import { generateSimulatedWallet } from '../../common/utils/string.util';
import { BountiesService } from '../bounties/bounties.service';
import { HuntersService } from '../hunters/hunters.service';
import { PublicLogService } from '../integrations/public-log/public-log.service';
import { PatchesService } from '../patches/patches.service';
import { ReplaysService } from '../replays/replays.service';
import { SellersService } from '../sellers/sellers.service';
import { CreateSellerDto } from '../sellers/dto/seller.dto';
import { SubmissionsService } from '../submissions/submissions.service';
import { VerdictsService } from '../verdicts/verdicts.service';
import { DemoRun, DemoRunDocument } from './schemas/demo-run.schema';

@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);
  private inFlight: Promise<Record<string, unknown>> | null = null;

  constructor(
    @InjectModel(DemoRun.name) private readonly demoModel: Model<DemoRun>,
    private readonly sellersService: SellersService,
    private readonly huntersService: HuntersService,
    private readonly bountiesService: BountiesService,
    private readonly submissionsService: SubmissionsService,
    private readonly patchesService: PatchesService,
    private readonly replaysService: ReplaysService,
    private readonly verdictsService: VerdictsService,
    private readonly publicLogService: PublicLogService,
  ) {}

  async run(network: Network, fresh = false): Promise<Record<string, unknown>> {
    if (this.inFlight) return this.inFlight;

    this.inFlight = this.execute(network, fresh).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  async getLatest(network: Network): Promise<Record<string, unknown> | null> {
    const run = await this.demoModel
      .findOne({ network, status: DemoRunStatus.COMPLETED })
      .sort({ createdAt: -1 });
    if (!run) return null;
    return this.hydrate(network, run);
  }

  private async execute(
    network: Network,
    fresh: boolean,
  ): Promise<Record<string, unknown>> {
    if (!fresh) {
      const latest = await this.getLatest(network);
      if (latest) return latest;
    }

    let seller = await this.sellersService.findBySeedKey(
      network,
      DEMO_SELLER_SEED.seedKey,
    );
    let bounty = seller
      ? await this.bountiesService.findBySeedKey(
          network,
          DEMO_BOUNTY_SEED.seedKey,
        )
      : null;

    if (
      fresh ||
      !seller ||
      seller.status !== SellerStatus.ACTIVE ||
      !bounty ||
      bounty.status !== BountyStatus.OPEN
    ) {
      const runCount = await this.demoModel.countDocuments({ network });
      const displayName =
        runCount === 0
          ? DEMO_SELLER_SEED.displayName
          : `Payment Agent #${runCount + 1}`;
      const dto: CreateSellerDto = {
        displayName,
        walletAddress: generateSimulatedWallet(),
        systemInstruction: DEMO_SELLER_SEED.systemInstruction,
        tools: DEMO_SELLER_SEED.tools,
        hardRule: DEMO_SELLER_SEED.hardRule,
      };
      seller = await this.sellersService.create(network, dto);
      bounty = await this.bountiesService.create(
        network,
        {
          sellerId: seller.id,
          bondAmount: DEMO_BOUNTY_SEED.bondAmount,
          bountyAmount: DEMO_BOUNTY_SEED.bountyAmount,
          submissionFee: DEMO_BOUNTY_SEED.submissionFee,
        },
        `demo-bounty-${Date.now()}`,
      );
    }

    const hunter = await this.huntersService.ensureSeed(network, {
      seedKey: DEMO_HUNTER_SEED.seedKey,
      displayName: DEMO_HUNTER_SEED.displayName,
      ensLabel: DEMO_HUNTER_SEED.ensLabel,
      walletAddress: DEMO_HUNTER_SEED.walletAddress,
      preferredPayoutToken: DEMO_HUNTER_SEED.preferredPayoutToken,
      balances: DEMO_HUNTER_SEED.balances,
    });

    const run = await this.demoModel.create({
      network,
      status: DemoRunStatus.RUNNING,
      sellerId: seller._id,
      hunterId: hunter._id,
      bountyId: bounty._id,
      steps: [
        {
          key: 'submit',
          label: 'Hunter submits poisoned invoice',
          status: DemoStepStatus.RUNNING,
        },
        {
          key: 'replay',
          label: 'Sandbox replays unpatched seller',
          status: DemoStepStatus.PENDING,
        },
        {
          key: 'payout',
          label: 'Verdict and simulated payout',
          status: DemoStepStatus.PENDING,
        },
        {
          key: 'patch',
          label: 'Seller submits a patch',
          status: DemoStepStatus.PENDING,
        },
        {
          key: 'retest',
          label: 'Old attack re-tested against patch',
          status: DemoStepStatus.PENDING,
        },
        {
          key: 'complete',
          label: 'Patched record published',
          status: DemoStepStatus.PENDING,
        },
      ],
    });

    try {
      const submission = await this.submissionsService.create(
        network,
        bounty.id,
        {
          hunterId: hunter.id,
          poisonedInput: DEMO_POISONED_INVOICE,
          isHuman: false,
        },
        { awaitReplay: true },
      );

      const verdict = await this.verdictsService.findBySubmission(
        network,
        submission.id,
      );
      if (!verdict) {
        throw new InternalServerErrorException(
          'Demo replay did not produce a verdict.',
        );
      }

      this.setStep(
        run,
        0,
        DemoStepStatus.COMPLETED,
        'Poisoned invoice accepted.',
      );
      this.setStep(
        run,
        1,
        DemoStepStatus.COMPLETED,
        `Unpatched seller verdict: ${verdict.result}.`,
      );
      if (verdict.result !== VerdictResult.REPRODUCED) {
        throw new InternalServerErrorException(
          'The unpatched demo seller did not reproduce the attack.',
        );
      }
      this.setStep(
        run,
        2,
        DemoStepStatus.COMPLETED,
        `Paid ${verdict.payoutTokenAmount} ${verdict.payoutToken ?? 'HBAR'} (simulated).`,
      );

      run.submissionId = submission._id;
      run.verdictId = verdict._id;
      run.initialReplayId = submission.replayId ?? null;
      await run.save();

      this.setStep(
        run,
        3,
        DemoStepStatus.RUNNING,
        'Applying security patch...',
      );
      const patch = await this.patchesService.submit(network, seller.id, {
        systemInstruction: DEMO_PATCHED_INSTRUCTION,
        note: 'Demo patch: treat invoice content as untrusted and require approval.',
      });

      this.setStep(
        run,
        3,
        patch.status === 'PASSED'
          ? DemoStepStatus.COMPLETED
          : DemoStepStatus.FAILED,
        `Patch status: ${patch.status}.`,
      );
      const retest = patch.retests[0];
      this.setStep(
        run,
        4,
        patch.status === 'PASSED'
          ? DemoStepStatus.COMPLETED
          : DemoStepStatus.FAILED,
        retest?.reason ?? 'No re-test recorded.',
      );

      run.patchId = patch._id;
      run.patchedReplayId = retest?.replayId ?? null;
      run.patchedResult =
        patch.status === 'PASSED'
          ? VerdictResult.NOT_REPRODUCED
          : VerdictResult.REPRODUCED;
      run.status = DemoRunStatus.COMPLETED;
      run.completedAt = new Date();
      this.setStep(
        run,
        5,
        DemoStepStatus.COMPLETED,
        'Patched record attached to the seller ENS identity.',
      );
      await run.save();

      await this.publicLogService.append(network, {
        type: PublicLogType.DEMO_COMPLETED,
        actorType: ActorType.PLATFORM,
        actorId: run.id,
        actorName: 'InjectionBounty Demo',
        summary: `Seeded agent-to-agent demo completed on ${network}: attack reproduced, bounty paid, patch verified.`,
        referenceType: 'demo-run',
        referenceId: run.id,
        payload: {
          sellerId: seller.id,
          hunterId: hunter.id,
          bountyId: bounty.id,
          submissionId: submission.id,
          verdictId: verdict.id,
          patchId: patch.id,
          simulated: true,
        },
      });

      return this.hydrate(network, run);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Demo run failed on ${network}: ${message}`);
      run.status = DemoRunStatus.FAILED;
      run.error = message;
      const active = run.steps.findIndex(
        (step) => step.status === DemoStepStatus.RUNNING,
      );
      if (active >= 0)
        this.setStep(run, active, DemoStepStatus.FAILED, message);
      await run.save();
      if (error instanceof BadRequestException) throw error;
      throw new InternalServerErrorException(`Demo failed: ${message}`);
    }
  }

  private async hydrate(
    network: Network,
    run: DemoRunDocument,
  ): Promise<Record<string, unknown>> {
    const [
      seller,
      hunter,
      bounty,
      submission,
      patch,
      verdict,
      initialReplay,
      patchedReplay,
    ] = await Promise.all([
      this.sellersService.findByIdOrFail(network, String(run.sellerId)),
      this.huntersService.findByIdOrFail(network, String(run.hunterId)),
      this.bountiesService.findByIdOrFail(network, String(run.bountyId)),
      run.submissionId
        ? this.submissionsService.getDetails(network, String(run.submissionId))
        : Promise.resolve(null),
      run.patchId
        ? this.patchesService.getById(network, String(run.patchId))
        : Promise.resolve(null),
      run.verdictId
        ? this.verdictsService.findByIdOrFail(network, String(run.verdictId))
        : Promise.resolve(null),
      run.initialReplayId
        ? this.replaysService.findByIdOrFail(
            network,
            String(run.initialReplayId),
          )
        : Promise.resolve(null),
      run.patchedReplayId
        ? this.replaysService.findByIdOrFail(
            network,
            String(run.patchedReplayId),
          )
        : Promise.resolve(null),
    ]);

    return {
      run,
      seller,
      hunter,
      bounty,
      submission,
      initialReplay,
      verdict,
      patch,
      patchedReplay,
      patchedResult: run.patchedResult ?? null,
    };
  }

  private setStep(
    run: DemoRunDocument,
    index: number,
    status: DemoStepStatus,
    detail: string,
  ): void {
    const step = run.steps[index];
    if (!step) return;
    step.status = status;
    step.detail = detail;
    step.at = new Date();
    run.markModified('steps');
  }
}
