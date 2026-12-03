import { Module } from '@nestjs/common';
import { BountiesModule } from '../bounties/bounties.module';
import { HuntersModule } from '../hunters/hunters.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { PatchesModule } from '../patches/patches.module';
import { SellersModule } from '../sellers/sellers.module';
import { SubmissionsModule } from '../submissions/submissions.module';
import { VerdictsModule } from '../verdicts/verdicts.module';
import { ProfilesController } from './profiles.controller';
import { ProfilesService } from './profiles.service';

@Module({
  imports: [
    SellersModule,
    HuntersModule,
    BountiesModule,
    SubmissionsModule,
    VerdictsModule,
    PatchesModule,
    IntegrationsModule,
  ],
  controllers: [ProfilesController],
  providers: [ProfilesService],
})
export class ProfilesModule {}
