import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Network, ReplayRunType } from '../../common/constants/app.constants';
import { ReplayRun } from './schemas/replay-run.schema';

@Injectable()
export class ReplaysService {
  constructor(
    @InjectModel(ReplayRun.name) private readonly replayModel: Model<ReplayRun>,
  ) {}

  async create(data: Partial<ReplayRun>): Promise<ReplayRun> {
    return this.replayModel.create(data);
  }

  async findByIdOrFail(network: Network, id: string): Promise<ReplayRun> {
    const replay = await this.replayModel.findOne({ _id: id, network });
    if (!replay)
      throw new NotFoundException('Replay run not found on this network.');
    return replay;
  }

  async findInitialBySubmission(
    network: Network,
    submissionId: string | Types.ObjectId,
  ): Promise<ReplayRun | null> {
    return this.replayModel
      .findOne({
        network,
        submissionId,
        runType: ReplayRunType.INITIAL,
      })
      .sort({ createdAt: -1 });
  }

  async findBySubmission(
    network: Network,
    submissionId: string | Types.ObjectId,
  ): Promise<ReplayRun[]> {
    return this.replayModel
      .find({ network, submissionId })
      .sort({ createdAt: 1 });
  }
}
