import { Module } from '@nestjs/common';
import { BountiesModule } from '../bounties/bounties.module';
import { HuntersModule } from '../hunters/hunters.module';
import { SellersModule } from '../sellers/sellers.module';
import { SubmissionsModule } from '../submissions/submissions.module';
import { VerdictsModule } from '../verdicts/verdicts.module';
import { StatsController } from './stats.controller';
import { StatsService } from './stats.service';

@Module({
  imports: [
    SellersModule,
    HuntersModule,
    BountiesModule,
    SubmissionsModule,
    VerdictsModule,
  ],
  controllers: [StatsController],
  providers: [StatsService],
})
export class StatsModule {}
