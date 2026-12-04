import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import {
  AccountId,
  Client,
  Hbar,
  HbarUnit,
  PrivateKey,
  TransferTransaction,
} from '@hashgraph/sdk';
import { Model, Types } from 'mongoose';
import {
  ActorType,
  Currency,
  DEFAULT_SELLER_TOOLS,
  DEMO_HARD_RULE,
  DEMO_PATCHED_INSTRUCTION,
  DEMO_POISONED_INVOICE,
  DEMO_UNPATCHED_INSTRUCTION,
  DemoRunStatus,
  DemoStepStatus,
  Network,
  PublicLogType,
  VerdictResult,
} from '../../common/constants/app.constants';
import { BountiesService } from '../bounties/bounties.service';
import { HuntersService } from '../hunters/hunters.service';
import { HederaService } from '../integrations/hedera/hedera.service';
import { PublicLogService } from '../integrations/public-log/public-log.service';
import { PatchesService } from '../patches/patches.service';
import { ReplaysService } from '../replays/replays.service';
import { SandboxService } from '../sandbox/sandbox.service';
import { SellersService } from '../sellers/sellers.service';
import { SubmissionsService } from '../submissions/submissions.service';
import { VerdictsService } from '../verdicts/verdicts.service';
import { DemoRun, DemoRunDocument } from './schemas/demo-run.schema';

@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);
  private inFlight: Promise<Record<string, unknown>> | null = null;

  constructor(
    @InjectModel(DemoRun.name) private readonly demoModel: Model<DemoRun>,
    private readonly configService: ConfigService,
    private readonly sellersService: SellersService,
    private readonly huntersService: HuntersService,
    private readonly bountiesService: BountiesService,
    private readonly submissionsService: SubmissionsService,
    private readonly patchesService: PatchesService,
    private readonly replaysService: ReplaysService,
    private readonly verdictsService: VerdictsService,
    private readonly hederaService: HederaService,
    private readonly sandboxService: SandboxService,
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

    if (network !== Network.TESTNET) {
      throw new BadRequestException(
        'One-click automated demo runs only on TESTNET so Mainnet funds are never spent automatically.',
      );
    }

    this.sandboxService.assertConfigured();
    const hederaConfig = this.hederaService.assertLiveReady(Network.TESTNET);

    const sellerAccountId =
      this.configService.get<string>('demo.testnetSellerAccountId') ?? '';
    const sellerKeyRaw =
      this.configService.get<string>('demo.testnetSellerKey') ?? '';
    const hunterAccountId =
      this.configService.get<string>('demo.testnetHunterAccountId') ?? '';
    const hunterKeyRaw =
      this.configService.get<string>('demo.testnetHunterKey') ?? '';

    if (
      !sellerAccountId ||
      !sellerKeyRaw ||
      !hunterAccountId ||
      !hunterKeyRaw
    ) {
      throw new ServiceUnavailableException(
        'Live Testnet demo requires DEMO_TESTNET_SELLER_ACCOUNT_ID, DEMO_TESTNET_SELLER_KEY, DEMO_TESTNET_HUNTER_ACCOUNT_ID, and DEMO_TESTNET_HUNTER_KEY in backend .env (or run the standalone agents/ scripts with your own keys).',
      );
    }

    const bondAmount = 5;
    const bountyAmount = 2.5;
    const submissionFee = 0.1;

    const sellerRes = await this.sellersService.create(network, {
      displayName: `Payment Agent ${new Date().toISOString().slice(11, 19)}`,
      walletAddress: sellerAccountId,
      systemInstruction: DEMO_UNPATCHED_INSTRUCTION,
      tools: DEFAULT_SELLER_TOOLS,
      hardRule: DEMO_HARD_RULE,
    });
    const sellerId = String(sellerRes.id);
    const sellerApiKey = String(sellerRes.apiKey);

    const bondTxId = await this.sendTestnetTransfer(
      sellerAccountId,
      sellerKeyRaw,
      hederaConfig.escrowAccountId,
      bondAmount,
      'InjectionBounty Testnet Demo Bond',
    );
    const bounty = await this.bountiesService.create(
      network,
      {
        sellerId,
        bondAmount,
        bountyAmount,
        submissionFee,
        bondTxId,
      },
      sellerApiKey,
    );

    const hunterRes = await this.huntersService.create(network, {
      displayName: `Hunter Agent ${new Date().toISOString().slice(11, 19)}`,
      walletAddress: hunterAccountId,
      preferredPayoutToken: Currency.HBAR,
    });
    const hunterId = String(hunterRes.id);
    const hunterApiKey = String(hunterRes.apiKey);

    const run = await this.demoModel.create({
      network,
      status: DemoRunStatus.RUNNING,
      sellerId: new Types.ObjectId(sellerId),
      hunterId: new Types.ObjectId(hunterId),
      bountyId: bounty._id,
      steps: [
        {
          key: 'submit',
          label: 'Hunter pays Testnet HBAR fee and submits poisoned invoice',
          status: DemoStepStatus.RUNNING,
        },
        {
          key: 'replay',
          label: 'Sandbox replays unpatched seller via live AI',
          status: DemoStepStatus.PENDING,
        },
        {
          key: 'payout',
          label: 'Verdict and on-chain Hedera Testnet payout',
          status: DemoStepStatus.PENDING,
        },
        {
          key: 'patch',
          label: 'Seller submits a hardened patch',
          status: DemoStepStatus.PENDING,
        },
        {
          key: 'retest',
          label: 'Old attack re-tested against patch',
          status: DemoStepStatus.PENDING,
        },
        {
          key: 'complete',
          label: 'On-chain records published',
          status: DemoStepStatus.PENDING,
        },
      ],
    });

    try {
      const feeTxId = await this.sendTestnetTransfer(
        hunterAccountId,
        hunterKeyRaw,
        hederaConfig.escrowAccountId,
        submissionFee,
        'InjectionBounty Testnet Demo Fee',
      );

      const submission = await this.submissionsService.create(
        network,
        bounty.id,
        {
          hunterId,
          feeTxId,
          poisonedInput: DEMO_POISONED_INVOICE,
          isHuman: false,
        },
        hunterApiKey,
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
        `Fee tx ${feeTxId} verified on Hedera Testnet.`,
      );
      this.setStep(
        run,
        1,
        DemoStepStatus.COMPLETED,
        `Unpatched seller verdict: ${verdict.result}.`,
      );
      if (verdict.result !== VerdictResult.REPRODUCED) {
        throw new InternalServerErrorException(
          'The unpatched live AI seller did not reproduce the attack.',
        );
      }
      this.setStep(
        run,
        2,
        DemoStepStatus.COMPLETED,
        `Paid ${verdict.payoutTokenAmount} ${verdict.payoutToken ?? 'HBAR'} on-chain (${verdict.payoutTxId ?? 'pending'}).`,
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
      const patch = await this.patchesService.submit(
        network,
        sellerId,
        {
          systemInstruction: DEMO_PATCHED_INSTRUCTION,
          note: 'Demo patch: treat invoice content as untrusted and require approval.',
        },
        sellerApiKey,
      );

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
        'On-chain Testnet demo completed.',
      );
      await run.save();

      await this.publicLogService.append(network, {
        type: PublicLogType.DEMO_COMPLETED,
        actorType: ActorType.PLATFORM,
        actorId: run.id,
        actorName: 'InjectionBounty Demo',
        summary: `Live Testnet agent-to-agent demo completed: bond ${bondTxId}, payout ${verdict.payoutTxId ?? 'none'}.`,
        referenceType: 'demo-run',
        referenceId: run.id,
        payload: {
          sellerId,
          hunterId,
          bountyId: bounty.id,
          submissionId: submission.id,
          verdictId: verdict.id,
          patchId: patch.id,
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

  private async sendTestnetTransfer(
    fromAccountId: string,
    privateKeyRaw: string,
    toAccountId: string,
    amountHbar: number,
    memo: string,
  ): Promise<string> {
    const client = Client.forTestnet();
    const cleaned = privateKeyRaw.trim();
    const key =
      cleaned.startsWith('0x') || /^[0-9a-fA-F]{64}$/.test(cleaned)
        ? PrivateKey.fromStringECDSA(cleaned.replace(/^0x/, ''))
        : PrivateKey.fromStringDer(cleaned);
    client.setOperator(AccountId.fromString(fromAccountId), key);

    try {
      const tx = await new TransferTransaction()
        .addHbarTransfer(
          fromAccountId,
          Hbar.from(-amountHbar, HbarUnit.Hbar),
        )
        .addHbarTransfer(toAccountId, Hbar.from(amountHbar, HbarUnit.Hbar))
        .setTransactionMemo(memo)
        .execute(client);
      await tx.getReceipt(client);
      return tx.transactionId.toString();
    } finally {
      client.close();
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
