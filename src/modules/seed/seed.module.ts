import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BountiesModule } from '../bounties/bounties.module';
import { HuntersModule } from '../hunters/hunters.module';
import { SellersModule } from '../sellers/sellers.module';
import { SeedService } from './seed.service';

@Module({
  imports: [ConfigModule, SellersModule, HuntersModule, BountiesModule],
  providers: [SeedService],
})
export class SeedModule {}
