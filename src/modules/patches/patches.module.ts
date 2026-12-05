import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AttacksModule } from '../attacks/attacks.module';
import { BountiesModule } from '../bounties/bounties.module';
import {
  SellerPatch,
  SellerPatchSchema,
} from '../sellers/schemas/seller-patch.schema';
import { SellersModule } from '../sellers/sellers.module';
import { SubmissionsModule } from '../submissions/submissions.module';
import {
  PatchesController,
  SellerPatchesController,
} from './patches.controller';
import { PatchesService } from './patches.service';

@Module({
  imports: [
    SellersModule,
    BountiesModule,
    SubmissionsModule,
    AttacksModule,
    MongooseModule.forFeature([
      { name: SellerPatch.name, schema: SellerPatchSchema },
    ]),
  ],
  controllers: [SellerPatchesController, PatchesController],
  providers: [PatchesService],
  exports: [PatchesService],
})
export class PatchesModule {}
