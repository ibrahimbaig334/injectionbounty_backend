import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DeterministicAgentAdapter } from './deterministic-agent.adapter';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';
import { SandboxService } from './sandbox.service';

@Module({
  imports: [ConfigModule],
  providers: [
    SandboxService,
    DeterministicAgentAdapter,
    OpenAiCompatibleAdapter,
  ],
  exports: [SandboxService],
})
export class SandboxModule {}
