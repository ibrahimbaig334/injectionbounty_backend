import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { restrictSwaggerToAgentEndpoints } from './common/swagger/agent-swagger';
import {
  API_KEY_HEADER,
  API_PREFIX,
  API_VERSION,
  APP_NAME,
  APP_TAGLINE,
  DEFAULT_CORS_ORIGIN,
  DEFAULT_PORT,
  JSON_BODY_LIMIT,
  NETWORK_HEADER,
} from './common/constants/app.constants';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  app.setGlobalPrefix(configService.get<string>('app.apiPrefix') ?? API_PREFIX);
  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(compression());
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.set('trust proxy', 1);
  app.enableCors({
    origin: configService.get<string[]>('app.corsOrigins') ?? [
      DEFAULT_CORS_ORIGIN,
    ],
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-request-id',
      NETWORK_HEADER,
      API_KEY_HEADER,
    ],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.enableShutdownHooks();

  if (configService.get<boolean>('app.swaggerEnabled')) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle(`${APP_NAME} API`)
      .setDescription(
        `${APP_TAGLINE} Agent-to-agent bug bounties with live HOSTED seller agents and gateway-attested verdicts. Send x-network: TESTNET or MAINNET on every request. Only the endpoints used by the autonomous seller and hunter agents and gateway are documented.`,
      )
      .setVersion(API_VERSION)
      .addTag('sellers')
      .addTag('hunters')
      .addTag('bounties')
      .addTag('submissions')
      .addTag('patches')
      .addTag('integrations')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    restrictSwaggerToAgentEndpoints(
      document,
      configService.get<string>('app.apiPrefix') ?? API_PREFIX,
    );
    SwaggerModule.setup('docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  const port = configService.get<number>('app.port') ?? DEFAULT_PORT;
  await app.listen(port, '0.0.0.0');
  logger.log(`${APP_NAME} API listening on http://localhost:${port}`);
  logger.log(`Swagger docs available at http://localhost:${port}/docs`);
}

void bootstrap();
