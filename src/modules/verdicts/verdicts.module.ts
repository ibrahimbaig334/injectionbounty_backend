import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BountiesModule } from '../bounties/bounties.module';
import { HuntersModule } from '../hunters/hunters.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { Verdict, VerdictSchema } from './schemas/verdict.schema';
import { VerdictsController } from './verdicts.controller';
import { VerdictsService } from './verdicts.service';

@Module({
  imports: [
    BountiesModule,
    HuntersModule,
    IntegrationsModule,
    MongooseModule.forFeature([{ name: Verdict.name, schema: VerdictSchema }]),
  ],
  controllers: [VerdictsController],
  providers: [VerdictsService],
  exports: [VerdictsService],
})
export class VerdictsModule {}
