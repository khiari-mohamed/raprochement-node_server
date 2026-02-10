import { Injectable, Logger } from '@nestjs/common';
import { AiClientService } from '../ai-client/ai-client.service';
import { OpenAIService } from '../llm/services/openai.service';

@Injectable()
export class MultiEngineMatcherService {
  private readonly logger = new Logger(MultiEngineMatcherService.name);

  constructor(
    private aiClient: AiClientService,
    private openaiService: OpenAIService
  ) {}

  async matchWithOpenAI(
    bankDesc: string,
    candidateDescs: string[],
    context: { amount: number; date: Date }
  ): Promise<{ matchIndex: number; confidence: number } | null> {
    try {
      // Enhanced prompt with Tunisian banking context
      const prompt = `You are an expert in Tunisian bank reconciliation with deep knowledge of:
- Tunisian banking terminology (CNSS, LEASING, CHQ, VIREMENT, PRELEVEMENT)
- Attijari Bank, ATB, BIAT statement formats
- Tunisian accounting standards (PCN - Plan Comptable National)
- Common transaction patterns in Tunisian businesses

Your task: Match this bank transaction to the best accounting entry.

🏦 BANK TRANSACTION:
- Description: "${bankDesc}"
- Amount: ${context.amount.toFixed(3)} TND
- Date: ${context.date.toISOString().split('T')[0]}

📚 ACCOUNTING CANDIDATES:
${candidateDescs.map((desc, i) => `${i}. "${desc}"`).join('\n')}

🎯 MATCHING RULES (Tunisian Banking):
1. Cheque numbers (CHQ, CHEQUE N°) must match exactly
2. CNSS (social security) → "CNSS" or "CNSS GERANT"
3. Commissions → "COMMISSION BANCAIRE" or "COM+TVA"
4. REGLEMENT (payment) → CHQ N° (same cheque number)
5. ENCAISSEMENT (receipt) → "REMISE CHQ" or "ENC CHQ"
6. VIREMENT (transfer) → "VIREMENT" (same beneficiary)
7. LEASING → "LEASING" or "ATTIJARI LEASING"
8. PRELEVEMENT (direct debit) → same organization name
9. Amounts within 1 TND tolerance (Tunisian Dinar)
10. Dates within 7 days tolerance
11. Ignore "REB CCA" (rejected check notation)
12. Match company names (LANDOR, OMEGA, ARTWAVE, etc.)

Think step-by-step:
1. Extract key identifiers (cheque #, company name, transaction type)
2. Check amount and date proximity
3. Match semantic meaning (payment vs receipt)
4. Consider Tunisian banking conventions

Return JSON: {"matchIndex": <index or -1 if no match>, "confidence": <0.0-1.0>, "reason": "<brief explanation>"}`;

      const response = await this.openaiService.extractJSON<{ matchIndex: number; confidence: number; reason: string }>(prompt);
      
      this.logger.debug(`OpenAI match: ${bankDesc.substring(0, 40)} → ${response.matchIndex >= 0 ? candidateDescs[response.matchIndex]?.substring(0, 40) : 'NO MATCH'} (${(response.confidence * 100).toFixed(0)}%) - ${response.reason}`);
      
      if (response.matchIndex >= 0 && response.matchIndex < candidateDescs.length && response.confidence >= 0.5) {
        return { matchIndex: response.matchIndex, confidence: response.confidence };
      }
    } catch (error) {
      this.logger.warn(`OpenAI matching failed: ${error.message}`);
    }
    return null;
  }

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

  /**
   * 🚀 SMART BATCH MATCHING - Process multiple bank transactions at once
   * More efficient and provides better context for LLM
   */
  async batchMatchWithOpenAI(
    bankTransactions: Array<{ desc: string; amount: number; date: Date }>,
    accountingTransactions: Array<{ desc: string; amount: number; date: Date }>
  ): Promise<Array<{ bankIndex: number; accIndex: number; confidence: number } | null>> {
    try {
      const prompt = `You are an expert in Tunisian bank reconciliation with deep knowledge of Tunisian banking (Attijari, ATB, BIAT) and accounting standards (PCN).

Match MULTIPLE bank transactions to accounting entries.

🏦 BANK TRANSACTIONS:
${bankTransactions.map((tx, i) => `${i}. "${tx.desc}" | ${tx.amount.toFixed(3)} TND | ${tx.date.toISOString().split('T')[0]}`).join('\n')}

📚 ACCOUNTING ENTRIES:
${accountingTransactions.map((tx, i) => `${i}. "${tx.desc}" | ${tx.amount.toFixed(3)} TND | ${tx.date.toISOString().split('T')[0]}`).join('\n')}

🎯 MATCHING RULES (Tunisian Banking):
1. Cheque numbers must match (CHQ, CHEQUE N°)
2. CNSS → "CNSS" or "CNSS GERANT"
3. Commission → "COMMISSION BANCAIRE" or "COM+TVA"
4. REGLEMENT CHQ → CHQ N° (same number)
5. ENCAISSEMENT → "REMISE CHQ" or "ENC CHQ"
6. VIREMENT → "VIREMENT" (same beneficiary)
7. LEASING → "LEASING" or "ATTIJARI LEASING"
8. PRELEVEMENT → same organization
9. Amounts within 1 TND, dates within 7 days
10. Match company names (LANDOR, OMEGA, ARTWAVE, etc.)
11. Ignore "REB CCA" (rejected check notation)
12. Consider transaction direction (payment vs receipt)

Think step-by-step for each transaction:
1. Extract identifiers (cheque #, company, type)
2. Check amount/date proximity
3. Match semantic meaning
4. Apply Tunisian conventions

Return JSON array: [{"bankIndex": 0, "accIndex": 2, "confidence": 0.95, "reason": "Cheque 182137 match"}, ...]
Return empty array [] if no matches found.`;

      const response = await this.openaiService.extractJSON<Array<{ bankIndex: number; accIndex: number; confidence: number; reason: string }>>(prompt);
      
      if (Array.isArray(response)) {
        this.logger.log(`🧠 Batch matched ${response.length} transactions`);
        return response.map(r => 
          r.confidence >= 0.5 ? { bankIndex: r.bankIndex, accIndex: r.accIndex, confidence: r.confidence } : null
        );
      }
    } catch (error) {
      this.logger.warn(`Batch OpenAI matching failed: ${error.message}`);
    }
    return [];
  }
}