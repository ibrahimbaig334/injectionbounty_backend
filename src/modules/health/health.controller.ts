import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { API_VERSION, APP_NAME } from '../../common/constants/app.constants';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly configService: ConfigService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Health check including MongoDB connectivity' })
  check() {
    const readyState = this.connection.readyState;
    const databaseConnected = readyState === 1;
    const payload = {
      status: databaseConnected ? 'ok' : 'degraded',
      app: APP_NAME,
      version: API_VERSION,
      environment: this.configService.get<string>('app.env'),
      database: databaseConnected ? 'connected' : 'disconnected',
      networks: this.configService.get<string[]>('app.enabledNetworks'),
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };

    if (!databaseConnected) {
      throw new ServiceUnavailableException(payload);
    }
    return payload;
  }
}
