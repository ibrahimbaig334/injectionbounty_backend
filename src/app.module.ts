import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import configuration from './config/configuration';
import { validateEnvironment } from './config/env.validation';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { NetworkContextMiddleware } from './common/middleware/network-context.middleware';
import { RequestContextMiddleware } from './common/middleware/request-context.middleware';
import { DatabaseModule } from './database/database.module';
import { AppController } from './app.controller';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { SellersModule } from './modules/sellers/sellers.module';
import { HuntersModule } from './modules/hunters/hunters.module';
import { BountiesModule } from './modules/bounties/bounties.module';
import { ReplaysModule } from './modules/replays/replays.module';
import { VerdictsModule } from './modules/verdicts/verdicts.module';
import { SandboxModule } from './modules/sandbox/sandbox.module';
import { SubmissionsModule } from './modules/submissions/submissions.module';
import { PatchesModule } from './modules/patches/patches.module';
import { DemoModule } from './modules/demo/demo.module';
import { ProfilesModule } from './modules/profiles/profiles.module';
import { StatsModule } from './modules/stats/stats.module';
import { SeedModule } from './modules/seed/seed.module';
import { HealthModule } from './modules/health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env'],
      load: [configuration],
      validate: validateEnvironment,
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        throttlers: [
          {
            ttl: configService.get<number>('throttle.ttl') ?? 60_000,
            limit: configService.get<number>('throttle.limit') ?? 180,
          },
        ],
      }),
    }),
    DatabaseModule,
    IntegrationsModule,
    SellersModule,
    HuntersModule,
    BountiesModule,
    ReplaysModule,
    VerdictsModule,
    SandboxModule,
    SubmissionsModule,
    PatchesModule,
    DemoModule,
    ProfilesModule,
    StatsModule,
    SeedModule,
    HealthModule,
  ],
  controllers: [AppController],
  providers: [
    RequestContextMiddleware,
    NetworkContextMiddleware,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(RequestContextMiddleware, NetworkContextMiddleware)
      .forRoutes({ path: '{*path}', method: RequestMethod.ALL });
  }
}
