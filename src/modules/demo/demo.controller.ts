import { Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { DemoRunQueryDto } from '../../common/dto/query.dto';
import { Network } from '../../common/constants/app.constants';
import { DemoService } from './demo.service';

@ApiTags('demo')
@Controller('demo')
export class DemoController {
  constructor(private readonly demoService: DemoService) {}

  @Post('run')
  @ApiOperation({
    summary: 'Run the seeded seller-vs-hunter demo on a network',
    description:
      'Runs the unpatched attack, settles the on-chain Testnet payout, applies a patch and re-tests the old attack.',
  })
  run(@CurrentNetwork() network: Network, @Query() query: DemoRunQueryDto) {
    return this.demoService.run(network, query.fresh ?? false);
  }

  @Get('latest')
  @ApiOperation({ summary: 'Get the latest completed demo run for a network' })
  latest(@CurrentNetwork() network: Network) {
    return this.demoService.getLatest(network);
  }
}
