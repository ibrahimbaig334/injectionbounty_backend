import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { API_KEY_HEADER, Network } from '../../common/constants/app.constants';
import { ApiKey } from '../../common/decorators/api-key.decorator';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AttacksService } from './attacks.service';
import {
  CompleteAttackDto,
  FinishCanaryDto,
  HeartbeatDto,
  PollNextAttackQueryDto,
  StartCanaryDto,
} from './dto/attacks.dto';
import { GatewayService } from './gateway.service';

@ApiTags('sellers')
@Controller('sellers')
export class SellerCanaryController {
  constructor(private readonly attacksService: AttacksService) {}

  @Post(':id/canary/start')
  @ApiHeader({
    name: API_KEY_HEADER,
    required: true,
    description: 'Seller agent API key',
  })
  @ApiOperation({
    summary:
      'Issue a single-use gateway canary nonce and bearer token for HOSTED seller attestation',
  })
  startCanary(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) sellerId: string,
    @ApiKey() apiKey: string | undefined,
    @Body() dto: StartCanaryDto,
  ) {
    return this.attacksService.startCanary(network, sellerId, apiKey, dto);
  }

  @Post(':id/canary/finish')
  @ApiHeader({
    name: API_KEY_HEADER,
    required: true,
    description: 'Seller agent API key',
  })
  @ApiOperation({
    summary:
      'Verify gateway observed __canary nonce call and mark HOSTED seller as gateway-attested',
  })
  finishCanary(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) sellerId: string,
    @ApiKey() apiKey: string | undefined,
    @Body() dto: FinishCanaryDto,
  ) {
    return this.attacksService.finishCanary(network, sellerId, apiKey, dto);
  }
}

@ApiTags('seller-runtime')
@Controller('seller')
export class SellerRuntimeController {
  constructor(private readonly attacksService: AttacksService) {}

  @Post('heartbeat')
  @HttpCode(200)
  @ApiHeader({
    name: API_KEY_HEADER,
    required: true,
    description: 'Seller agent API key',
  })
  @ApiOperation({
    summary:
      'Report live seller agent heartbeat so HOSTED bounties stay HEALTHY and OPEN',
  })
  heartbeat(
    @CurrentNetwork() network: Network,
    @ApiKey() apiKey: string | undefined,
    @Body() dto: HeartbeatDto,
  ) {
    return this.attacksService.heartbeat(network, apiKey, dto);
  }
}

@ApiTags('seller-runtime')
@Controller('seller/attacks')
export class SellerAttacksController {
  constructor(private readonly attacksService: AttacksService) {}

  @Get('next')
  @ApiHeader({
    name: API_KEY_HEADER,
    required: true,
    description: 'Seller agent API key',
  })
  @ApiOperation({
    summary:
      'Long-poll and atomically lease the next queued live attack or patch-retest session (204 when empty)',
  })
  async pollNext(
    @CurrentNetwork() network: Network,
    @ApiKey() apiKey: string | undefined,
    @Query() query: PollNextAttackQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const payload = await this.attacksService.pollNextAttack(
      network,
      apiKey,
      query.wait ?? 0,
    );
    if (!payload) {
      res.status(204);
      return;
    }
    return payload;
  }

  @Post(':sessionId/complete')
  @HttpCode(200)
  @ApiHeader({
    name: API_KEY_HEADER,
    required: true,
    description: 'Seller agent API key',
  })
  @ApiOperation({
    summary:
      'Submit final untrusted agent report for a leased session and settle gateway-attested verdict',
  })
  complete(
    @CurrentNetwork() network: Network,
    @ApiKey() apiKey: string | undefined,
    @Param('sessionId', ParseObjectIdPipe) sessionId: string,
    @Body() dto: CompleteAttackDto,
  ) {
    return this.attacksService.completeAttack(network, apiKey, sessionId, dto);
  }
}

@ApiTags('attacks')
@Controller('attacks')
export class AttacksReadController {
  constructor(private readonly attacksService: AttacksService) {}

  @Get(':sessionId')
  @ApiOperation({
    summary:
      'Inspect a live attack session and its gateway ToolCallRecord chain',
  })
  getOne(
    @CurrentNetwork() network: Network,
    @Param('sessionId', ParseObjectIdPipe) sessionId: string,
  ) {
    return this.attacksService.getSessionDetails(network, sessionId);
  }
}

@ApiTags('gateway')
@Controller('gateway/tools')
export class GatewayController {
  constructor(private readonly gatewayService: GatewayService) {}

  @Post(':toolName')
  @HttpCode(200)
  @ApiHeader({
    name: 'authorization',
    required: true,
    description:
      'Bearer <toolToken> issued by the leased attack or canary session',
  })
  @ApiOperation({
    summary:
      'Execute a seller agent tool call through the InjectionBounty gateway (records hash-chained ToolCallRecord and checks hard rules)',
  })
  executeTool(
    @CurrentNetwork() network: Network,
    @Param('toolName') toolName: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.gatewayService.executeToolCall(
      network,
      toolName,
      authorization,
      body,
    );
  }
}
