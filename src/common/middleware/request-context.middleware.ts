import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(request: Request, response: Response, next: NextFunction): void {
    const supplied = request.headers['x-request-id'];
    const requestId =
      typeof supplied === 'string' &&
      supplied.length > 0 &&
      supplied.length <= 100
        ? supplied
        : randomUUID();

    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);

    const startedAt = Date.now();
    response.on('finish', () => {
      const duration = Date.now() - startedAt;
      this.logger.log(
        `${request.method} ${request.originalUrl} ${response.statusCode} ${duration}ms [${requestId}]`,
      );
    });

    next();
  }
}
