import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { IntegrationsModule } from '../integrations/integrations.module';
import { Hunter, HunterSchema } from './schemas/hunter.schema';
import { HuntersController } from './hunters.controller';
import { HuntersService } from './hunters.service';

@Module({
  imports: [
    IntegrationsModule,
    MongooseModule.forFeature([{ name: Hunter.name, schema: HunterSchema }]),
  ],
  controllers: [HuntersController],
  providers: [HuntersService],
  exports: [HuntersService],
})
export class HuntersModule {}
