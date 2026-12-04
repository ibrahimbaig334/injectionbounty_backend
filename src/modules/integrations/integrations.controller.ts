import { Controller, Get, Param, Query } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  IntegrationMode,
  LIVE_NETWORK_NOTICE,
  Network,
} from '../../common/constants/app.constants';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import {
  ListLedgerQueryDto,
  ListPublicLogQueryDto,
} from '../../common/dto/query.dto';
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
  @ApiOperation({ summary: 'Get live network and integration readiness' })
  getStatus(@CurrentNetwork() network: Network) {
    const apiKey = this.configService.get<string>('ai.apiKey') ?? '';
    const model = this.configService.get<string>('ai.model') ?? '';
    const baseUrl = this.configService.get<string>('ai.baseUrl') ?? '';
    const aiConfigured = Boolean(apiKey.trim());

    return {
      network,
      hedera: this.hederaService.getStatus(network),
      ens: this.ensService.getStatus(network),
      uniswap: this.uniswapService.getStatus(network),
      ai: {
        mode: aiConfigured
          ? IntegrationMode.LIVE
          : IntegrationMode.UNCONFIGURED,
        provider: 'openai-compatible',
        baseUrl,
        model,
        configured: aiConfigured,
        deterministicSettings: {
          temperature: this.configService.get<number>('ai.temperature'),
          seed: this.configService.get<number>('ai.seed'),
        },
      },
      disclaimer: LIVE_NETWORK_NOTICE,
    };
  }

  @Get('ledger')
  @ApiOperation({
    summary: 'List verified on-chain settlement ledger entries for a network',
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
  @ApiOperation({ summary: 'Resolve an ENS identity by name' })
  getByName(@CurrentNetwork() network: Network, @Param('name') name: string) {
    return this.ensService.getByName(network, name);
  }
}
