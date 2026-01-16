import { Injectable } from '@nestjs/common';
import * as Fuse from 'fuse.js';

@Injectable()
export class IntelligentMatcher {
  private readonly patternMappings = {
    'REGLEMENT CHEQUE \\d+': 'CHÈQUE',
    'ENG/SIGNATURE \\w+': 'COMMISSION BANCAIRE',
    'PAIEMENT EFFET \\d+': 'EFFET',
    'VIREMENT.*': 'VIREMENT',
    'EFFET IMPAYE \\d+': 'EFFET IMPAYÉ',
    'COMMISSION.*': 'FRAIS',
    'DEBLOCAGE CREDIT.*': 'CRÉDIT',
    'AGIOS.*': 'INTÉRÊTS',
  };

  private readonly keywordMappings = {
    'oxford': 'OXFORD',
    'mare': 'MARE',
    'mcc': 'MCC',
    'chammam': 'CHAMMAM',
    'virement': 'TRANSFERT',
    'cheque': 'CHÈQUE',
    'effet': 'EFFET',
    'impaye': 'IMPAYÉ',
    'commission': 'FRAIS',
    'agios': 'INTÉRÊTS',
  };

  normalizeDescription(desc: string): string {
    if (!desc) return '';
    
    let normalized = desc.toUpperCase();
    
    // Remove numbers and references
    normalized = normalized.replace(/\d{8,}/g, '');
    normalized = normalized.replace(/\b\d{6,}\b/g, '');
    normalized = normalized.replace(/R\d{7}/g, '');
    normalized = normalized.replace(/\d{8}/g, '');
    
    // Remove stop words
    const stopWords = ['01 08', '02 08', 'REGLEMENT', 'PAIEMENT', 'VIREMENT', 'TN', 'BQ'];
    stopWords.forEach(word => {
      normalized = normalized.replace(new RegExp(word, 'gi'), '');
    });
    
    // Clean up whitespace
    normalized = normalized.replace(/\s+/g, ' ').trim();
    
    return normalized;
  }

  extractKeywords(desc: string): string[] {
    const normalized = this.normalizeDescription(desc);
    const stopWords = new Set(['AU', 'ET', 'DE', 'LA', 'LE', 'DU', 'DES', 'LES', 'POUR', 'SUR']);
    
    return normalized.split(' ')
      .filter(word => word.length > 2 && !stopWords.has(word))
      .map(word => word.toUpperCase());
  }

  async compareWithAI(bankDesc: string, accountingDesc: string): Promise<number> {
    const normBank = this.normalizeDescription(bankDesc);
    const normAccounting = this.normalizeDescription(accountingDesc);
    
    if (normBank === normAccounting) return 1.0;
    
    const bankKeywords = this.extractKeywords(bankDesc);
    const accountingKeywords = this.extractKeywords(accountingDesc);
    const intersection = bankKeywords.filter(kw => accountingKeywords.includes(kw));
    const union = [...new Set([...bankKeywords, ...accountingKeywords])];
    const keywordScore = union.length > 0 ? intersection.length / union.length : 0;
    
    return keywordScore;
  }

  findBestMatch(
    bankDesc: string,
    accountingDescs: string[],
    amounts: number[],
    bankAmount: number,
  ): { index: number; score: number } {
    if (!accountingDescs || accountingDescs.length === 0) {
      return { index: -1, score: 0 };
    }

    const normBank = this.normalizeDescription(bankDesc);
    const normAccounting = accountingDescs.map(d => this.normalizeDescription(d));
    
    const bankKeywords = this.extractKeywords(bankDesc);
    
    let bestMatchIdx = -1;
    let bestScore = 0;

    for (let i = 0; i < accountingDescs.length; i++) {
      const accDesc = normAccounting[i];
      const accAmount = amounts[i];
      
      const textScore = this.calculateTextSimilarity(normBank, accDesc);
      const amountScore = Math.abs(accAmount - bankAmount) < 0.01 ? 1.0 : 0.0;
      
      const accKeywords = this.extractKeywords(accountingDescs[i]);
      const keywordIntersection = new Set(
        bankKeywords.filter(kw => accKeywords.includes(kw))
      );
      const keywordUnion = new Set([...bankKeywords, ...accKeywords]);
      const keywordScore = keywordUnion.size > 0 
        ? keywordIntersection.size / keywordUnion.size 
        : 0;
      
      const compositeScore = (textScore * 0.3) + (amountScore * 0.5) + (keywordScore * 0.2);
      
      if (compositeScore > bestScore) {
        bestScore = compositeScore;
        bestMatchIdx = i;
      }
    }

    return { index: bestMatchIdx, score: bestScore };
  }

  private calculateTextSimilarity(str1: string, str2: string): number {
    if (!str1 || !str2) return 0;
    if (str1 === str2) return 1;
    
    const len1 = str1.length;
    const len2 = str2.length;
    
    const matrix = Array(len1 + 1).fill(null).map(() => Array(len2 + 1).fill(null));
    
    for (let i = 0; i <= len1; i++) matrix[i][0] = i;
    for (let j = 0; j <= len2; j++) matrix[0][j] = j;
    
    for (let i = 1; i <= len1; i++) {
      for (let j = 1; j <= len2; j++) {
        const cost = str1[i - 1] === str2[j - 1] ? 0 : 1;
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j - 1] + cost
        );
      }
    }
    
    const distance = matrix[len1][len2];
    const maxLength = Math.max(len1, len2);
    
    return maxLength > 0 ? 1 - (distance / maxLength) : 1;
  }
}
