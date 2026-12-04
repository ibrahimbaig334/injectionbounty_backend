import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { API_KEY_HEADER } from '../constants/app.constants';

export const ApiKey = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<Request>();
    const value = request.headers[API_KEY_HEADER];
    return typeof value === 'string' ? value : undefined;
  },
);
