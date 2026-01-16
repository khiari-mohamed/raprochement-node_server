import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

interface HistoricalPattern {
  bankPattern: string;
  accountingPattern: string;
  amountRange: { min: number; max: number };
  typicalDateDiff: number;
  frequency: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'irregular';
  confidence: number;
  matchCount: number;
  lastSeen: Date;
}

@Injectable()
export class HistoricalPatternService {
  private readonly logger = new Logger(HistoricalPatternService.name);
  private patternCache: Map<string, HistoricalPattern> = new Map();

  constructor(private prisma: PrismaService) {
    this.loadPatterns();
  }

  // LAYER 5: Match using historical patterns
  async findHistoricalMatch(
    bankTx: any,
    candidates: any[]
  ): Promise<{ transaction: any; score: number; pattern: string } | null> {
    
    if (candidates.length === 0) return null;

    // Extract pattern signature from bank transaction
    const bankSignature = this.extractSignature(bankTx);
    
    let bestMatch: any = null;
    let bestScore = 0;
    let matchedPattern = '';

    for (const accTx of candidates) {
      const accSignature = this.extractSignature(accTx);
      
      // Check if this pattern exists in history
      const pattern = this.findMatchingPattern(bankSignature, accSignature);
      
      if (pattern) {
        // Calculate score based on pattern confidence and current match quality
        const score = this.calculateHistoricalScore(bankTx, accTx, pattern);
        
        if (score > bestScore && score >= 0.65) {
          bestScore = score;
          bestMatch = accTx;
          matchedPattern = `${pattern.bankPattern} → ${pattern.accountingPattern}`;
        }
      }
    }

    if (bestMatch) {
      this.logger.log(`  ✓ Historical pattern: ${matchedPattern} (${(bestScore * 100).toFixed(0)}%)`);
    }

    return bestMatch ? { transaction: bestMatch, score: bestScore, pattern: matchedPattern } : null;
  }

  // Learn from validated matches
  async learnPattern(bankTx: any, accountingTx: any, isCorrect: boolean): Promise<void> {
    if (!isCorrect) return; // Only learn from correct matches

    const bankSig = this.extractSignature(bankTx);
    const accSig = this.extractSignature(accountingTx);
    const patternKey = `${bankSig}::${accSig}`;

    const existing = this.patternCache.get(patternKey);
    
    if (existing) {
      // Update existing pattern
      existing.matchCount++;
      existing.confidence = Math.min(0.98, existing.confidence + 0.02);
      existing.lastSeen = new Date();
      
      // Update typical date difference (moving average)
      const dateDiff = Math.abs(bankTx.date.getTime() - accountingTx.date.getTime()) / 86400000;
      existing.typicalDateDiff = (existing.typicalDateDiff * 0.8) + (dateDiff * 0.2);
      
      // Update amount range
      existing.amountRange.min = Math.min(existing.amountRange.min, Math.abs(bankTx.amount));
      existing.amountRange.max = Math.max(existing.amountRange.max, Math.abs(bankTx.amount));
    } else {
      // Create new pattern
      const newPattern: HistoricalPattern = {
        bankPattern: bankSig,
        accountingPattern: accSig,
        amountRange: {
          min: Math.abs(bankTx.amount),
          max: Math.abs(bankTx.amount),
        },
        typicalDateDiff: Math.abs(bankTx.date.getTime() - accountingTx.date.getTime()) / 86400000,
        frequency: this.detectFrequency(bankTx),
        confidence: 0.70,
        matchCount: 1,
        lastSeen: new Date(),
      };
      
      this.patternCache.set(patternKey, newPattern);
    }

    // Persist to database
    await this.savePattern(patternKey);
  }

  // Extract signature (pattern) from transaction
  private extractSignature(tx: any): string {
    const desc = tx.description?.toUpperCase() || '';
    
    // Detect recurring patterns
    if (desc.includes('CNSS')) return 'CNSS_PAYMENT';
    if (desc.includes('LEASING')) return 'LEASING_PAYMENT';
    if (desc.includes('COMMISSION')) return 'BANK_COMMISSION';
    if (desc.includes('TVA')) return 'VAT_PAYMENT';
    if (desc.includes('SALAIRE') || desc.includes('VIREMENT MULTIPLE')) return 'SALARY_PAYMENT';
    
    // Extract cheque pattern
    const chequeMatch = desc.match(/CHE?Q?UE?\s*N?°?\s*(\d{6})/i);
    if (chequeMatch) return `CHEQUE_${chequeMatch[1].substring(0, 3)}XXX`;
    
    // Extract virement pattern
    const virementMatch = desc.match(/VIR(?:EMENT)?\s*(\d{6})/i);
    if (virementMatch) return `VIREMENT_${virementMatch[1].substring(0, 3)}XXX`;
    
    // Extract company name pattern
    const companies = ['LANDOR', 'OMEGA', 'ARTWAVE', 'SERVIMAX', 'SUBSCRIBE', 'JAWHRA'];
    for (const company of companies) {
      if (desc.includes(company)) return `VENDOR_${company}`;
    }
    
    // Generic pattern based on keywords
    const keywords = desc
      .replace(/[^A-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 3)
      .slice(0, 3)
      .join('_');
    
    return keywords || 'UNKNOWN';
  }

  // Find matching pattern in cache
  private findMatchingPattern(bankSig: string, accSig: string): HistoricalPattern | null {
    const exactKey = `${bankSig}::${accSig}`;
    const exact = this.patternCache.get(exactKey);
    
    if (exact && exact.confidence >= 0.65) {
      return exact;
    }

    // Fuzzy pattern matching
    for (const [key, pattern] of this.patternCache.entries()) {
      if (pattern.confidence < 0.60) continue;
      
      const bankMatch = this.fuzzyPatternMatch(bankSig, pattern.bankPattern);
      const accMatch = this.fuzzyPatternMatch(accSig, pattern.accountingPattern);
      
      if (bankMatch && accMatch) {
        return pattern;
      }
    }

    return null;
  }

  // Fuzzy pattern matching
  private fuzzyPatternMatch(sig1: string, sig2: string): boolean {
    if (sig1 === sig2) return true;
    
    // Check if both are same type
    const type1 = sig1.split('_')[0];
    const type2 = sig2.split('_')[0];
    
    return type1 === type2;
  }

  // Calculate score based on historical pattern
  private calculateHistoricalScore(bankTx: any, accTx: any, pattern: HistoricalPattern): number {
    let score = 0;

    // Pattern confidence (40%)
    score += pattern.confidence * 0.40;

    // Amount within expected range (30%)
    const amount = Math.abs(bankTx.amount);
    if (amount >= pattern.amountRange.min && amount <= pattern.amountRange.max) {
      score += 0.30;
    } else {
      const deviation = Math.min(
        Math.abs(amount - pattern.amountRange.min),
        Math.abs(amount - pattern.amountRange.max)
      );
      const tolerance = (pattern.amountRange.max - pattern.amountRange.min) * 0.2;
      score += Math.max(0, 0.30 * (1 - deviation / tolerance));
    }

    // Date difference matches typical pattern (20%)
    const dateDiff = Math.abs(bankTx.date.getTime() - accTx.date.getTime()) / 86400000;
    const dateDiffScore = Math.max(0, 1 - Math.abs(dateDiff - pattern.typicalDateDiff) / 7);
    score += dateDiffScore * 0.20;

    // Recency bonus (10%)
    const daysSinceLastSeen = (Date.now() - pattern.lastSeen.getTime()) / 86400000;
    const recencyScore = Math.max(0, 1 - daysSinceLastSeen / 90); // 90 days decay
    score += recencyScore * 0.10;

    return Math.min(1.0, score);
  }

  // Detect transaction frequency
  private detectFrequency(tx: any): 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'irregular' {
    const desc = tx.description?.toUpperCase() || '';
    
    if (desc.includes('CNSS')) return 'monthly';
    if (desc.includes('LEASING')) return 'monthly';
    if (desc.includes('SALAIRE')) return 'monthly';
    if (desc.includes('COMMISSION')) return 'irregular';
    
    return 'irregular';
  }

  // Load patterns from database
  private async loadPatterns(): Promise<void> {
    try {
      const stored = await this.prisma.systemConfig.findUnique({
        where: { key: 'historical_patterns' },
      });

      if (stored) {
        const patterns = JSON.parse(stored.value);
        for (const [key, pattern] of Object.entries(patterns)) {
          this.patternCache.set(key, pattern as HistoricalPattern);
        }
        this.logger.log(`✅ Loaded ${this.patternCache.size} historical patterns`);
      }
    } catch (error) {
      this.logger.warn(`Failed to load historical patterns: ${error.message}`);
    }
  }

  // Save pattern to database
  private async savePattern(patternKey: string): Promise<void> {
    try {
      const patterns = Object.fromEntries(this.patternCache);
      
      await this.prisma.systemConfig.upsert({
        where: { key: 'historical_patterns' },
        update: {
          value: JSON.stringify(patterns),
        },
        create: {
          key: 'historical_patterns',
          value: JSON.stringify(patterns),
        },
      });
    } catch (error) {
      this.logger.warn(`Failed to save pattern: ${error.message}`);
    }
  }

  // Get pattern statistics
  async getPatternStats(): Promise<any> {
    const patterns = Array.from(this.patternCache.values());
    
    return {
      totalPatterns: patterns.length,
      highConfidence: patterns.filter(p => p.confidence >= 0.85).length,
      mediumConfidence: patterns.filter(p => p.confidence >= 0.70 && p.confidence < 0.85).length,
      recurring: patterns.filter(p => p.matchCount >= 3).length,
      topPatterns: patterns
        .sort((a, b) => b.matchCount - a.matchCount)
        .slice(0, 10)
        .map(p => ({
          pattern: `${p.bankPattern} → ${p.accountingPattern}`,
          matches: p.matchCount,
          confidence: (p.confidence * 100).toFixed(0) + '%',
          frequency: p.frequency,
        })),
    };
  }
}
