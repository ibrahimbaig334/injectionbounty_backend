import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ReplaysService } from './replays.service';
import { ReplayRun, ReplayRunSchema } from './schemas/replay-run.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ReplayRun.name, schema: ReplayRunSchema },
    ]),
  ],
  providers: [ReplaysService],
  exports: [ReplaysService],
})
export class ReplaysModule {}
