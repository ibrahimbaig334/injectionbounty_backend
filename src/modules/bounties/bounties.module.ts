import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { IntegrationsModule } from '../integrations/integrations.module';
import { SellersModule } from '../sellers/sellers.module';
import { BountiesController } from './bounties.controller';
import { BountiesService } from './bounties.service';
import { Bounty, BountySchema } from './schemas/bounty.schema';

@Module({
  imports: [
    SellersModule,
    IntegrationsModule,
    MongooseModule.forFeature([{ name: Bounty.name, schema: BountySchema }]),
  ],
  controllers: [BountiesController],
  providers: [BountiesService],
  exports: [BountiesService, MongooseModule],
})
export class BountiesModule {}
