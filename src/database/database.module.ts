import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';

@Module({
  imports: [
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        uri: configService.getOrThrow<string>('database.uri'),
        autoIndex: true,
        serverSelectionTimeoutMS: 15_000,
        maxPoolSize: 10,
        retryAttempts: 3,
        retryDelay: 3_000,
      }),
    }),
  ],
  exports: [MongooseModule],
})
export class DatabaseModule {}
