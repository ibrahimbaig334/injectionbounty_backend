import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { Network } from '../../common/constants/app.constants';
import { ProfilesService } from './profiles.service';

@ApiTags('profiles')
@Controller()
export class ProfilesController {
  constructor(private readonly profilesService: ProfilesService) {}

  @Get('sellers/:id/profile')
  @ApiOperation({
    summary: 'Get a seller profile, ENS record, bounties, attacks and patches',
  })
  sellerProfile(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.profilesService.getSellerProfile(network, id);
  }

  @Get('hunters/:id/profile')
  @ApiOperation({
    summary: 'Get a hunter profile, ENS record, submissions and earnings',
  })
  hunterProfile(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.profilesService.getHunterProfile(network, id);
  }
}
