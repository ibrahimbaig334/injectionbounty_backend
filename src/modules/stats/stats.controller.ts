import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { Network } from '../../common/constants/app.constants';
import { StatsService } from './stats.service';

@ApiTags('stats')
@Controller('stats')
export class StatsController {
  constructor(private readonly statsService: StatsService) {}

  @Get()
  @ApiOperation({ summary: 'Get network-scoped product statistics' })
  getStats(@CurrentNetwork() network: Network) {
    return this.statsService.getStats(network);
  }
}
