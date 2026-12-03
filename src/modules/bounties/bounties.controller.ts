import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { ListBountiesQueryDto } from '../../common/dto/query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { Network } from '../../common/constants/app.constants';
import { BountiesService } from './bounties.service';
import { CreateBountyDto, WithdrawBountyDto } from './dto/bounty.dto';

@ApiTags('bounties')
@Controller('bounties')
export class BountiesController {
  constructor(private readonly bountiesService: BountiesService) {}

  @Post()
  @ApiOperation({ summary: 'Create a bounty and deposit a simulated bond' })
  create(@CurrentNetwork() network: Network, @Body() dto: CreateBountyDto) {
    return this.bountiesService.create(network, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List bounties, optionally filtered by status or seller',
  })
  list(
    @CurrentNetwork() network: Network,
    @Query() query: ListBountiesQueryDto,
  ) {
    return this.bountiesService.findAll(network, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one bounty by id' })
  getOne(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.bountiesService.findByIdOrFail(network, id);
  }

  @Post(':id/withdraw')
  @ApiOperation({
    summary: 'Withdraw the remaining bond from an open or patched bounty',
  })
  withdraw(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: WithdrawBountyDto,
  ) {
    return this.bountiesService.withdraw(network, id, dto);
  }
}
