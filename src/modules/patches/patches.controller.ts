import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { API_KEY_HEADER, Network } from '../../common/constants/app.constants';
import { ApiKey } from '../../common/decorators/api-key.decorator';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { CreatePatchDto } from '../submissions/dto/submission.dto';
import { PatchesService } from './patches.service';

@ApiTags('patches')
@Controller('sellers')
export class SellerPatchesController {
  constructor(private readonly patchesService: PatchesService) {}

  @Post(':sellerId/patches')
  @ApiHeader({
    name: API_KEY_HEADER,
    required: true,
    description: 'Seller API key',
  })
  @ApiOperation({
    summary: 'Submit a seller patch and re-test every reproduced attack',
  })
  create(
    @CurrentNetwork() network: Network,
    @Param('sellerId', ParseObjectIdPipe) sellerId: string,
    @Body() dto: CreatePatchDto,
    @ApiKey() apiKey: string | undefined,
  ) {
    return this.patchesService.submit(network, sellerId, dto, apiKey);
  }

  @Get(':sellerId/patches')
  @ApiOperation({ summary: 'List patch attempts for a seller' })
  list(
    @CurrentNetwork() network: Network,
    @Param('sellerId', ParseObjectIdPipe) sellerId: string,
  ) {
    return this.patchesService.listBySeller(network, sellerId);
  }
}

@ApiTags('patches')
@Controller('patches')
export class PatchesController {
  constructor(private readonly patchesService: PatchesService) {}

  @Get(':id')
  @ApiOperation({ summary: 'Get one patch with its re-test replays' })
  getOne(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.patchesService.getById(network, id);
  }
}
