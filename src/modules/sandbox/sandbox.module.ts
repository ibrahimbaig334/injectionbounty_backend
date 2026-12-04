import { Module } from '@nestjs/common';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';
import { SandboxService } from './sandbox.service';

@Module({
  providers: [OpenAiCompatibleAdapter, SandboxService],
  exports: [SandboxService],
})
export class SandboxModule {}
