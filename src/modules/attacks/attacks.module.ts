import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BountiesModule } from '../bounties/bounties.module';
import { HuntersModule } from '../hunters/hunters.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import {
  SellerPatch,
  SellerPatchSchema,
} from '../sellers/schemas/seller-patch.schema';
import { SellersModule } from '../sellers/sellers.module';
import {
  Submission,
  SubmissionSchema,
} from '../submissions/schemas/submission.schema';
import { VerdictsModule } from '../verdicts/verdicts.module';
import {
  AttacksReadController,
  GatewayController,
  SellerAttacksController,
  SellerCanaryController,
  SellerRuntimeController,
} from './attacks.controller';
import { AttacksService } from './attacks.service';
import { GatewayService } from './gateway.service';
import {
  AttackSession,
  AttackSessionSchema,
} from './schemas/attack-session.schema';
import {
  ToolCallRecord,
  ToolCallRecordSchema,
} from './schemas/tool-call-record.schema';

@Module({
  imports: [
    SellersModule,
    BountiesModule,
    HuntersModule,
    VerdictsModule,
    IntegrationsModule,
    MongooseModule.forFeature([
      { name: AttackSession.name, schema: AttackSessionSchema },
      { name: ToolCallRecord.name, schema: ToolCallRecordSchema },
      { name: Submission.name, schema: SubmissionSchema },
      { name: SellerPatch.name, schema: SellerPatchSchema },
    ]),
  ],
  controllers: [
    SellerCanaryController,
    SellerRuntimeController,
    SellerAttacksController,
    AttacksReadController,
    GatewayController,
  ],
  providers: [GatewayService, AttacksService],
  exports: [GatewayService, AttacksService],
})
export class AttacksModule {}
