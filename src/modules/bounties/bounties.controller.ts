import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { API_KEY_HEADER, Network } from '../../common/constants/app.constants';
import { ApiKey } from '../../common/decorators/api-key.decorator';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { ListBountiesQueryDto } from '../../common/dto/query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { BountiesService } from './bounties.service';
import { CreateBountyDto, WithdrawBountyDto } from './dto/bounty.dto';

@ApiTags('bounties')
@Controller('bounties')
export class BountiesController {
  constructor(private readonly bountiesService: BountiesService) {}

  @Post()
  @ApiHeader({
    name: API_KEY_HEADER,
    required: true,
    description: 'Seller API key',
  })
  @ApiOperation({
    summary: 'Verify an on-chain Hedera bond deposit and open a bounty',
  })
  create(
    @CurrentNetwork() network: Network,
    @Body() dto: CreateBountyDto,
    @ApiKey() apiKey: string | undefined,
  ) {
    return this.bountiesService.create(network, dto, apiKey);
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
  @ApiHeader({
    name: API_KEY_HEADER,
    required: true,
    description: 'Seller API key',
  })
  @ApiOperation({
    summary: 'Withdraw the remaining HBAR bond on-chain and close the bounty',
  })
  withdraw(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: WithdrawBountyDto,
    @ApiKey() apiKey: string | undefined,
  ) {
    return this.bountiesService.withdraw(network, id, dto, apiKey);
  }
}
