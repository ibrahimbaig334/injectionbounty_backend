import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

interface MongoLikeError {
  code?: number;
  name?: string;
  message?: string;
  keyValue?: Record<string, unknown>;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = 'Internal Server Error';
    let message: string | string[] = 'An unexpected error occurred.';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const payload = exception.getResponse();
      if (typeof payload === 'string') {
        message = payload;
        error = exception.name.replace(/Exception$/, '');
      } else if (typeof payload === 'object' && payload !== null) {
        const body = payload as Record<string, unknown>;
        message = (body.message as string | string[]) ?? exception.message;
        error =
          (body.error as string) ?? exception.name.replace(/Exception$/, '');
      }
    } else {
      const mongoError = exception as MongoLikeError;
      if (mongoError?.code === 11000) {
        statusCode = HttpStatus.CONFLICT;
        error = 'Conflict';
        message = 'A record with this value already exists.';
        this.logger.warn(
          `Duplicate key rejected: ${mongoError.message ?? JSON.stringify(mongoError.keyValue ?? {})}`,
        );
      } else if (mongoError?.name === 'ValidationError') {
        statusCode = HttpStatus.BAD_REQUEST;
        error = 'Validation Error';
        message = mongoError.message ?? 'Database validation failed.';
      } else if (mongoError?.name === 'CastError') {
        statusCode = HttpStatus.BAD_REQUEST;
        error = 'Bad Request';
        message = 'Invalid identifier or value.';
      } else {
        const stack =
          exception instanceof Error ? exception.stack : String(exception);
        this.logger.error(stack);
      }
    }

    response.status(statusCode).json({
      success: false,
      statusCode,
      error,
      message,
      path: request.originalUrl,
      requestId: request.requestId,
      timestamp: new Date().toISOString(),
    });
  }
}
