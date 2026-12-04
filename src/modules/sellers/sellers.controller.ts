import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { ListSellersQueryDto } from '../../common/dto/query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { Network } from '../../common/constants/app.constants';
import { CreateSellerDto } from './dto/seller.dto';
import { SellersService } from './sellers.service';

@ApiTags('sellers')
@Controller('sellers')
export class SellersController {
  constructor(private readonly sellersService: SellersService) {}

  @Post()
  @ApiOperation({
    summary: 'Register a seller agent with wallet proof and issue an API key',
  })
  create(@CurrentNetwork() network: Network, @Body() dto: CreateSellerDto) {
    return this.sellersService.create(network, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List seller agents on a network' })
  list(
    @CurrentNetwork() network: Network,
    @Query() query: ListSellersQueryDto,
  ) {
    return this.sellersService.findAll(network, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one seller agent by id' })
  getOne(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.sellersService.findByIdOrFail(network, id);
  }
}
