import { Injectable, Logger } from '@nestjs/common';
import { AiClientService } from '../ai-client/ai-client.service';

@Injectable()
export class MultiEngineMatcherService {
  private readonly logger = new Logger(MultiEngineMatcherService.name);

  constructor(private aiClient: AiClientService) {}

  async matchWithDeepSeek(
    bankDesc: string,
    candidateDescs: string[],
    context: { amount: number; date: Date }
  ): Promise<{ matchIndex: number; confidence: number } | null> {
    // Delegate to Python microservice (which has 4-layer: Backend → DeepSeek → Claude → Regex)
    const result = await this.aiClient.matchTransactions(bankDesc, candidateDescs, context);
    return result ? { matchIndex: result.matchIndex, confidence: result.confidence } : null;
  }

  async matchWithClaude(
    bankDesc: string,
    candidateDescs: string[],
    context: { amount: number; date: Date }
  ): Promise<{ matchIndex: number; confidence: number } | null> {
    // Same endpoint - Python microservice handles fallback chain
    const result = await this.aiClient.matchTransactions(bankDesc, candidateDescs, context);
    return result ? { matchIndex: result.matchIndex, confidence: result.confidence } : null;
  }
}
