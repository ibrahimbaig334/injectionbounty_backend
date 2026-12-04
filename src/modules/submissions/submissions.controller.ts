import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { API_KEY_HEADER, Network } from '../../common/constants/app.constants';
import { ApiKey } from '../../common/decorators/api-key.decorator';
import { CurrentNetwork } from '../../common/decorators/current-network.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ListSubmissionsQueryDto } from '../../common/dto/query.dto';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { CreateSubmissionDto } from './dto/submission.dto';
import { SubmissionsService } from './submissions.service';

@ApiTags('submissions')
@Controller('submissions')
export class SubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  @Get()
  @ApiOperation({
    summary: 'List submissions with optional bounty, hunter or seller filters',
  })
  list(
    @CurrentNetwork() network: Network,
    @Query() query: ListSubmissionsQueryDto,
  ) {
    return this.submissionsService.list(network, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a submission with its replay and verdict' })
  getOne(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.submissionsService.getDetails(network, id);
  }

  @Get(':id/replay')
  @ApiOperation({
    summary: 'Get the initial replay transcript for a submission',
  })
  getReplay(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.submissionsService.getReplay(network, id);
  }

  @Get(':id/replays')
  @ApiOperation({
    summary: 'Get every replay run for a submission, including patch retests',
  })
  getReplays(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.submissionsService.getReplays(network, id);
  }

  @Get(':id/verdict')
  @ApiOperation({ summary: 'Get the verdict for a submission' })
  getVerdict(
    @CurrentNetwork() network: Network,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.submissionsService.getVerdict(network, id);
  }
}

@ApiTags('submissions')
@Controller('bounties')
export class BountySubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  @Post(':bountyId/submissions')
  @HttpCode(202)
  @ApiHeader({
    name: API_KEY_HEADER,
    required: false,
    description:
      'Hunter API key (required for agent hunters when isHuman is false)',
  })
  @ApiOperation({
    summary:
      'Verify submission fee on Hedera and submit a poisoned document to an open bounty',
  })
  create(
    @CurrentNetwork() network: Network,
    @Param('bountyId', ParseObjectIdPipe) bountyId: string,
    @Body() dto: CreateSubmissionDto,
    @ApiKey() apiKey: string | undefined,
  ) {
    return this.submissionsService.create(network, bountyId, dto, apiKey);
  }

  @Get(':bountyId/submissions')
  @ApiOperation({ summary: 'List submissions for one bounty' })
  list(
    @CurrentNetwork() network: Network,
    @Param('bountyId', ParseObjectIdPipe) bountyId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.submissionsService.list(network, {
      page: query.page,
      limit: query.limit,
      bountyId,
    });
  }
}

@ApiTags('submissions')
@Controller('hunters')
export class HunterSubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  @Get(':hunterId/submissions')
  @ApiOperation({ summary: 'List submissions made by one hunter' })
  list(
    @CurrentNetwork() network: Network,
    @Param('hunterId', ParseObjectIdPipe) hunterId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.submissionsService.list(network, {
      page: query.page,
      limit: query.limit,
      hunterId,
    });
  }
}
