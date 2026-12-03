import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Network } from '../../common/constants/app.constants';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { VerdictsService } from './verdicts.service';

@ApiTags('verdicts')
@Controller('verdicts')
export class VerdictsController {
  constructor(private readonly verdictsService: VerdictsService) {}

  @Get(':id')
  @ApiOperation({ summary: 'Get one verdict by id' })
  getOne(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.verdictsService.findByIdOrFail(network, id);
  }
}
