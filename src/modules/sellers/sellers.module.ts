import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { IntegrationsModule } from '../integrations/integrations.module';
import { Seller, SellerSchema } from './schemas/seller.schema';
import { SellerPatch, SellerPatchSchema } from './schemas/seller-patch.schema';
import { SellersController } from './sellers.controller';
import { SellersService } from './sellers.service';

@Module({
  imports: [
    IntegrationsModule,
    MongooseModule.forFeature([
      { name: Seller.name, schema: SellerSchema },
      { name: SellerPatch.name, schema: SellerPatchSchema },
    ]),
  ],
  controllers: [SellersController],
  providers: [SellersService],
  exports: [SellersService, MongooseModule],
})
export class SellersModule {}
