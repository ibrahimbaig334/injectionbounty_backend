import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AttacksModule } from '../attacks/attacks.module';
import { BountiesModule } from '../bounties/bounties.module';
import { HuntersModule } from '../hunters/hunters.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { ReplaysModule } from '../replays/replays.module';
import { SellersModule } from '../sellers/sellers.module';
import { VerdictsModule } from '../verdicts/verdicts.module';
import { Submission, SubmissionSchema } from './schemas/submission.schema';
import {
  BountySubmissionsController,
  HunterSubmissionsController,
  SubmissionsController,
} from './submissions.controller';
import { SubmissionsService } from './submissions.service';

@Module({
  imports: [
    BountiesModule,
    HuntersModule,
    SellersModule,
    ReplaysModule,
    VerdictsModule,
    AttacksModule,
    IntegrationsModule,
    MongooseModule.forFeature([
      { name: Submission.name, schema: SubmissionSchema },
    ]),
  ],
  controllers: [
    SubmissionsController,
    BountySubmissionsController,
    HunterSubmissionsController,
  ],
  providers: [SubmissionsService],
  exports: [SubmissionsService],
})
export class SubmissionsModule {}
