import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  API_VERSION,
  APP_NAME,
  APP_TAGLINE,
  LIVE_NETWORK_NOTICE,
  NETWORK_HEADER,
  Network,
} from './common/constants/app.constants';

@ApiTags('meta')
@Controller()
export class AppController {
  constructor(private readonly configService: ConfigService) {}

  @Get()
  @ApiOperation({
    summary: 'API metadata, enabled networks and sandbox disclaimer',
  })
  getInfo() {
    return {
      app: APP_NAME,
      tagline: APP_TAGLINE,
      version: API_VERSION,
      environment: this.configService.get<string>('app.env'),
      networks: this.configService.get<Network[]>('app.enabledNetworks'),
      defaultNetwork: this.configService.get<Network>('app.defaultNetwork'),
      networkHeader: NETWORK_HEADER,
      docs: '/docs',
      apiPrefix: `/${this.configService.get<string>('app.apiPrefix')}`,
      disclaimer: LIVE_NETWORK_NOTICE,
    };
  }
}
