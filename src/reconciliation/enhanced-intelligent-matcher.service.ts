import { Injectable, Logger } from '@nestjs/common';
import { OpenAIService } from '../llm/services/openai.service';
import { RagService } from '../llm/services/rag.service';

interface MatchContext {
  amount: number;
  date: Date;
  transactionType?: string;
  previousMatches?: any[];
  companyNames?: string[];
}

@Injectable()
export class EnhancedIntelligentMatcher {
  private readonly logger = new Logger(EnhancedIntelligentMatcher.name);

  constructor(
    private openAI: OpenAIService,
    private rag: RagService,
  ) {}

  /**
   * Enhanced matching with RAG context and intelligent analysis
   */
  async matchWithContext(
    bankDesc: string,
    candidates: string[],
    context: MatchContext
  ): Promise<{ matchIndex: number; confidence: number; reasoning: string } | null> {
    
    // 1. Get RAG context for better understanding
    const ragContext = await this.rag.getRelevantContext(bankDesc, context);
    
    // 2. Extract intelligent features
    const features = this.extractFeatures(bankDesc, context);
    
    // 3. Build enhanced prompt with context
    const prompt = this.buildEnhancedPrompt(bankDesc, candidates, context, ragContext, features);
    
    // 4. Call OpenAI with enhanced prompt
    try {
      const response = await this.openAI.complete({
        system: `You are an expert accountant specializing in Tunisian bank reconciliation (Plan Comptable National).
Your task is to match bank transactions with accounting entries with HIGH ACCURACY.

MATCHING RULES:
1. Amount must match (tolerance: ±0.01 TND)
2. Date should be close (within 7 days)
3. Description similarity is KEY
4. Consider transaction types (VIREMENT, CHEQUE, PRELEVEMENT, etc.)
5. Look for company names, reference numbers
6. Consider Tunisian accounting practices

Return ONLY a JSON object:
{
  "matchIndex": <index or -1>,
  "confidence": <0.0-1.0>,
  "reasoning": "<brief explanation>"
}`,
        user: prompt
      }, {
        temperature: 0.1,
        maxTokens: 500,
      });

      const result = JSON.parse(response.content);
      
      if (result.matchIndex >= 0 && result.confidence >= 0.5) {
        this.logger.debug(`✓ Match found: ${bankDesc.substring(0, 40)} → ${candidates[result.matchIndex].substring(0, 40)} (${(result.confidence * 100).toFixed(0)}%)`);
        return result;
      }
      
      return null;
    } catch (error) {
      this.logger.warn(`Enhanced matching failed: ${error.message}`);
      return null;
    }
  }

  /**
   * Extract intelligent features from transaction
   */
  private extractFeatures(description: string, context: MatchContext): any {
    const desc = description.toUpperCase();
    
    return {
      hasReference: /\d{6,}/.test(description),
      transactionType: this.detectTransactionType(desc),
      companyName: this.extractCompanyName(desc),
      amount: context.amount,
      isLargeAmount: Math.abs(context.amount) > 10000,
      keywords: this.extractKeywords(desc),
    };
  }

  /**
   * Build enhanced prompt with all context
   */
  private buildEnhancedPrompt(
    bankDesc: string,
    candidates: string[],
    context: MatchContext,
    ragContext: string,
    features: any
  ): string {
    return `
BANK TRANSACTION:
Description: "${bankDesc}"
Amount: ${context.amount} TND
Date: ${context.date.toISOString().split('T')[0]}
Type: ${features.transactionType || 'UNKNOWN'}
${features.companyName ? `Company: ${features.companyName}` : ''}

ACCOUNTING CANDIDATES (${candidates.length}):
${candidates.map((c, i) => `[${i}] ${c}`).join('\n')}

CONTEXT:
${ragContext}

FEATURES:
- Has Reference: ${features.hasReference}
- Large Amount: ${features.isLargeAmount}
- Keywords: ${features.keywords.join(', ')}

Find the BEST match considering:
1. Amount proximity
2. Date proximity  
3. Description similarity
4. Transaction type
5. Company name
6. Reference numbers

Return JSON with matchIndex (-1 if no match), confidence (0.0-1.0), and reasoning.
`;
  }

  /**
   * Detect transaction type
   */
  private detectTransactionType(desc: string): string | null {
    if (desc.includes('VIREMENT') || desc.includes('VIR ')) return 'VIREMENT';
    if (desc.includes('CHEQUE') || desc.includes('CHQ')) return 'CHEQUE';
    if (desc.includes('PRELEVEMENT')) return 'PRELEVEMENT';
    if (desc.includes('ENCAISSEMENT')) return 'ENCAISSEMENT';
    if (desc.includes('COMMISSION')) return 'COMMISSION';
    if (desc.includes('AGIOS')) return 'AGIOS';
    if (desc.includes('LEASING')) return 'LEASING';
    if (desc.includes('CNSS')) return 'CNSS';
    return null;
  }

  /**
   * Extract company name
   */
  private extractCompanyName(desc: string): string | null {
    // Common patterns for company names
    const patterns = [
      /(?:STE|SOCIETE|SA|SARL)\s+([A-Z\s]+)/,
      /([A-Z]{3,}(?:\s+[A-Z]{3,})*)/,
    ];

    for (const pattern of patterns) {
      const match = desc.match(pattern);
      if (match && match[1] && match[1].length > 3) {
        return match[1].trim();
      }
    }

    return null;
  }

  /**
   * Extract keywords
   */
  private extractKeywords(desc: string): string[] {
    const stopWords = ['DE', 'LA', 'LE', 'ET', 'DU', 'AU', 'EN', 'POUR', 'SUR'];
    return desc
      .split(/\s+/)
      .filter(w => w.length > 3 && !stopWords.includes(w))
      .slice(0, 5);
  }
}
