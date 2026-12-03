import {
  BadRequestException,
  Injectable,
  NestMiddleware,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NextFunction, Request, Response } from 'express';
import { NETWORK_HEADER, Network } from '../constants/app.constants';

@Injectable()
export class NetworkContextMiddleware implements NestMiddleware {
  constructor(private readonly configService: ConfigService) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const raw = (
      request.headers[NETWORK_HEADER] as string | undefined
    )?.toUpperCase();
    const fallback =
      this.configService.get<Network>('app.defaultNetwork') ?? Network.TESTNET;
    const network = (raw || fallback) as Network;
    const enabled =
      this.configService.get<Network[]>('app.enabledNetworks') ?? [];

    if (!Object.values(Network).includes(network)) {
      throw new BadRequestException(
        `Unsupported network "${raw}". Use ${Object.values(Network).join(' or ')}.`,
      );
    }

    if (!enabled.includes(network)) {
      throw new BadRequestException(
        `Network ${network} is disabled by the operator.`,
      );
    }

    request.network = network;
    response.setHeader(NETWORK_HEADER, network);
    next();
  }
}
