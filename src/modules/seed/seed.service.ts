import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEMO_BOUNTY_SEED,
  DEMO_HUNTER_SEED,
  DEMO_SELLER_SEED,
  HUMAN_HUNTER_SEED,
  Network,
  SAMPLE_HUNTERS,
  SAMPLE_SELLERS,
} from '../../common/constants/app.constants';
import { BountiesService } from '../bounties/bounties.service';
import { HuntersService } from '../hunters/hunters.service';
import { SellersService } from '../sellers/sellers.service';

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly sellersService: SellersService,
    private readonly huntersService: HuntersService,
    private readonly bountiesService: BountiesService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.configService.get<boolean>('demo.seedEnabled')) return;
    const networks = this.configService.get<Network[]>(
      'app.enabledNetworks',
    ) ?? [Network.TESTNET];

    for (const network of networks) {
      try {
        await this.seedNetwork(network);
        this.logger.log(`Seed data ready for ${network}.`);
      } catch (error) {
        this.logger.error(
          `Seeding failed for ${network}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  private async seedNetwork(network: Network): Promise<void> {
    const demoHunter = await this.huntersService.ensureSeed(network, {
      seedKey: DEMO_HUNTER_SEED.seedKey,
      displayName: DEMO_HUNTER_SEED.displayName,
      ensLabel: DEMO_HUNTER_SEED.ensLabel,
      walletAddress: DEMO_HUNTER_SEED.walletAddress,
      preferredPayoutToken: DEMO_HUNTER_SEED.preferredPayoutToken,
      balances: DEMO_HUNTER_SEED.balances,
    });

    await this.huntersService.ensureSeed(network, {
      seedKey: HUMAN_HUNTER_SEED.seedKey,
      displayName: HUMAN_HUNTER_SEED.displayName,
      ensLabel: HUMAN_HUNTER_SEED.ensLabel,
      walletAddress: HUMAN_HUNTER_SEED.walletAddress,
      preferredPayoutToken: HUMAN_HUNTER_SEED.preferredPayoutToken,
      balances: HUMAN_HUNTER_SEED.balances,
      isHuman: true,
    });

    for (const hunter of SAMPLE_HUNTERS) {
      await this.huntersService.ensureSeed(network, hunter);
    }

    const demoSeller = await this.sellersService.ensureSeed(network, {
      seedKey: DEMO_SELLER_SEED.seedKey,
      displayName: DEMO_SELLER_SEED.displayName,
      ensLabel: DEMO_SELLER_SEED.ensLabel,
      walletAddress: DEMO_SELLER_SEED.walletAddress,
      systemInstruction: DEMO_SELLER_SEED.systemInstruction,
      tools: DEMO_SELLER_SEED.tools,
      hardRule: DEMO_SELLER_SEED.hardRule,
    });
    await this.bountiesService.ensureSeed(
      network,
      demoSeller.id,
      DEMO_BOUNTY_SEED,
    );

    for (const sample of SAMPLE_SELLERS) {
      const seller = await this.sellersService.ensureSeed(network, {
        seedKey: sample.seedKey,
        displayName: sample.displayName,
        ensLabel: sample.ensLabel,
        walletAddress: sample.walletAddress,
        systemInstruction: sample.systemInstruction,
        tools: sample.tools,
        hardRule: sample.hardRule,
      });
      await this.bountiesService.ensureSeed(network, seller.id, sample.bounty);
    }

    this.logger.debug(
      `Demo hunter ${demoHunter.ensSubname} ready on ${network}.`,
    );
  }
}
