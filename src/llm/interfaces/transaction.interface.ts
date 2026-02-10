// D:\house_md\rapprochement-app\server\src\llm\interfaces\transaction.interface.ts
export type BankType = 'attijari' | 'atb' | 'biat' | 'bna' | 'bte' | 'auto';
export type TransactionType = 'debit' | 'credit' | 'fee' | 'transfer';
export type TransactionSubType = 'check' | 'transfer' | 'card' | 'social_security' | 'salary' | 'bank_commission' | 'other';

export interface ExtractedTransaction {
  id: string;
  date: Date;
  originalDate: string;
  description: string;
  normalizedDescription: string;
  amount: number;
  currency: string;
  type: TransactionType;
  subType: TransactionSubType;
  reference?: string;
  balanceAfter?: number;
  vatAmount?: number;
  commissionAmount?: number;
  bankSpecific: {
    bankType: BankType;
    operationCode?: string;
    hasVAT: boolean;
    detectedKeywords: string[];
  };
  metadata: TransactionMetadata;
}

export interface TransactionMetadata {
  extractionMethod: 'llm' | 'regex' | 'regex_fallback';
  confidence: number;
  sourceLine: number;
  validationFlags: string[];
}

export interface ExtractionResult {
  transactions: ExtractedTransaction[];
  metadata: {
    bankType: BankType;
    totalExtracted: number;
    totalAmount: number;
    debitCount: number;
    creditCount: number;
    feeCount: number;
    averageConfidence: number;
    extractionTime: number;
    cost: number;
    tokenUsage: number;
    warnings: string[];
    modelUsed: string;
  };
}

export interface ExtractionOptions {
  includeValidation?: boolean;
  includeExamples?: boolean;
  maxTextLength?: number;
  confidenceThreshold?: number;
}

export interface MatchingOptions {
  allowGroupMatching?: boolean;
  maxDateDifference?: number;
  minConfidence?: number;
}

export interface RAGContext {
  similarPatterns: Array<{
    pattern: string;
    frequency: number;
    successRate: number;
    confidence?: number;
  }>;
  bankSpecificRules: Array<{
    rule: string;
    applicability: number;
  }>;
  historicalMatches: Array<{
    bankDescription: string;
    accountingDescription: string;
    matchConfidence: number;
  }>;
}

export interface MatchResult {
  bankTransactionId: string;
  accountingTransactionId: string | string[];
  confidence: number;
  matchType: 'exact' | 'fuzzy' | 'semantic' | 'group';
  reasoning: string;
  amountDifference: number;
  dateDifference: number;
}