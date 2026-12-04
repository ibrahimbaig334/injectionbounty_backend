import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BountiesModule } from '../bounties/bounties.module';
import { HuntersModule } from '../hunters/hunters.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { PatchesModule } from '../patches/patches.module';
import { ReplaysModule } from '../replays/replays.module';
import { SandboxModule } from '../sandbox/sandbox.module';
import { SellersModule } from '../sellers/sellers.module';
import { SubmissionsModule } from '../submissions/submissions.module';
import { VerdictsModule } from '../verdicts/verdicts.module';
import { DemoController } from './demo.controller';
import { DemoService } from './demo.service';
import { DemoRun, DemoRunSchema } from './schemas/demo-run.schema';

@Module({
  imports: [
    SellersModule,
    HuntersModule,
    BountiesModule,
    SubmissionsModule,
    PatchesModule,
    ReplaysModule,
    SandboxModule,
    VerdictsModule,
    IntegrationsModule,
    MongooseModule.forFeature([{ name: DemoRun.name, schema: DemoRunSchema }]),
  ],
  controllers: [DemoController],
  providers: [DemoService],
  exports: [DemoService],
})
export class DemoModule {}
