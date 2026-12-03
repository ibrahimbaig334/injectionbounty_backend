import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import {
  ListLedgerQueryDto,
  ListPublicLogQueryDto,
} from '../../common/dto/query.dto';
import {
  DETERMINISTIC_MODEL_ID,
  Network,
  SIMULATION_DISCLAIMER,
} from '../../common/constants/app.constants';
import { EnsService } from './ens/ens.service';
import { HederaService } from './hedera/hedera.service';
import { PublicLogService } from './public-log/public-log.service';
import { UniswapService } from './uniswap/uniswap.service';

@ApiTags('integrations')
@Controller('integrations')
export class IntegrationsController {
  constructor(
    private readonly hederaService: HederaService,
    private readonly ensService: EnsService,
    private readonly uniswapService: UniswapService,
    private readonly configService: ConfigService,
  ) {}

  @Get('status')
  @ApiOperation({ summary: 'Get network and integration status' })
  getStatus(@CurrentNetwork() network: Network) {
    const provider =
      this.configService.get<string>('ai.provider') ?? 'deterministic';
    return {
      network,
      hedera: this.hederaService.getStatus(network),
      ens: {
        mode: 'SIMULATED',
        parentName: this.ensService.getParentName(network),
        note: 'ENS records are stored in a network-scoped simulated registry.',
      },
      uniswap: this.uniswapService.getStatus(),
      ai: {
        provider,
        // Report the model that actually runs, not the configured fallback.
        model:
          provider === 'openai-compatible'
            ? (this.configService.get<string>('ai.model') ??
              DETERMINISTIC_MODEL_ID)
            : DETERMINISTIC_MODEL_ID,
        deterministicSettings: {
          temperature: this.configService.get<number>('ai.temperature'),
          seed: this.configService.get<number>('ai.seed'),
        },
      },
      disclaimer: SIMULATION_DISCLAIMER,
    };
  }

  @Get('ledger')
  @ApiOperation({
    summary: 'List simulated settlement ledger entries for a network',
  })
  listLedger(
    @CurrentNetwork() network: Network,
    @Query() query: ListLedgerQueryDto,
  ) {
    return this.hederaService.list(network, query.type, query);
  }
}

@ApiTags('public-log')
@Controller('public-log')
export class PublicLogController {
  constructor(private readonly publicLogService: PublicLogService) {}

  @Get()
  @ApiOperation({ summary: 'List the append-only public log for a network' })
  list(
    @CurrentNetwork() network: Network,
    @Query() query: ListPublicLogQueryDto,
  ) {
    return this.publicLogService.list(network, query.type, query);
  }
}

@ApiTags('ens')
@Controller('ens')
export class EnsController {
  constructor(private readonly ensService: EnsService) {}

  @Get(':name')
  @ApiOperation({ summary: 'Resolve a simulated ENS identity by name' })
  getByName(@CurrentNetwork() network: Network, @Param('name') name: string) {
    return this.ensService.getByName(network, name);
  }
}
