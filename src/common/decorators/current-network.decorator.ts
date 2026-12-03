import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { Network } from '../constants/app.constants';

export const CurrentNetwork = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Network => {
    const request = context.switchToHttp().getRequest<Request>();
    return request.network ?? Network.TESTNET;
  },
);
