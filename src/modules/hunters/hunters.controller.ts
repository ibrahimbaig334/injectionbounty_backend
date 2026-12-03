import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { ListHuntersQueryDto } from '../../common/dto/query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { Network } from '../../common/constants/app.constants';
import { CreateHunterDto } from './dto/hunter.dto';
import { HuntersService } from './hunters.service';

@ApiTags('hunters')
@Controller('hunters')
export class HuntersController {
  constructor(private readonly huntersService: HuntersService) {}

  @Post()
  @ApiOperation({ summary: 'Register a hunter agent' })
  create(@CurrentNetwork() network: Network, @Body() dto: CreateHunterDto) {
    return this.huntersService.create(network, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List hunter agents on a network' })
  list(
    @CurrentNetwork() network: Network,
    @Query() query: ListHuntersQueryDto,
  ) {
    return this.huntersService.findAll(network, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one hunter agent by id' })
  getOne(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.huntersService.findByIdOrFail(network, id);
  }
}
