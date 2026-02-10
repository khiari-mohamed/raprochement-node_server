// D:\house_md\rapprochement-app\server\src\llm\services\transaction-extractor.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { OpenAIService } from './openai.service';
import { PdfExtractorService } from './pdf-extractor.service';
import { SmartPromptBuilder } from '../prompts/prompt-builder';
import { PrismaService } from '../../prisma/prisma.service';
import { 
  ExtractedTransaction, 
  BankType,
  ExtractionResult,
  TransactionMetadata 
} from '../interfaces/transaction.interface';

@Injectable()
export class TransactionExtractorService {
  private readonly logger = new Logger(TransactionExtractorService.name);

  constructor(
    private openaiService: OpenAIService,
    private pdfExtractor: PdfExtractorService,
    private prisma: PrismaService
  ) {}

  async extractFromPDF(
    pdfBuffer: Buffer,
    userBankType?: string,
    confidenceThreshold: number = 0.7,
    fileId?: string  // For checkpoint persistence
  ): Promise<ExtractionResult> {
    const startTime = Date.now();

    try {
      // Step 1: Extract text from PDF
      this.logger.log('📄 Step 1: Extracting text from PDF...');
      const { text: rawText, metadata: pdfMetadata } = await this.pdfExtractor.extractText(pdfBuffer);
      
      this.logger.log(`📊 PDF Info: ${pdfMetadata.pageCount} pages, ${pdfMetadata.textLength} chars, quality: ${pdfMetadata.quality}`);
      
      if (!rawText || rawText.length < 100) {
        throw new Error('PDF extraction failed or text too short');
      }

      // CRITICAL: Detect if this is an accounting ledger FIRST
      // Check for Grand Livre (General Ledger) specific indicators
      const hasDebitCredit = rawText.includes('Débit') && rawText.includes('Crédit');
      const hasGrandLivre = /Grand[\s-]?Livre|Ledger|Compte.*progressif|Mouvement.*débit.*crédit/i.test(rawText);
      const isBankStatement = /EXTRAIT DE COMPTE|Bank Statement|Relevé bancaire/i.test(rawText);
      
      // Grand Livre = accounting ledger, Bank statement = NOT accounting ledger
      const isAccountingLedger = hasGrandLivre && !isBankStatement;

      // Step 2: Auto-detect bank type (use user input if provided)
      this.logger.log('🏦 Step 2: Detecting bank type...');
      let bankType: BankType;
      
      if (userBankType && userBankType !== 'auto') {
        bankType = userBankType as BankType;
        this.logger.log(`✅ Using user-specified bank type: ${bankType}`);
      } else if (isAccountingLedger) {
        // For accounting ledgers, still detect bank but log it
        bankType = SmartPromptBuilder.detectBankType(rawText);
        this.logger.log(`✅ Detected ACCOUNTING LEDGER (bank format: ${bankType})`);
      } else {
        bankType = SmartPromptBuilder.detectBankType(rawText);
        this.logger.log(`✅ Auto-detected bank type: ${bankType}`);
      }

      // Step 3: Preprocess and chunk
      this.logger.log('🤖 Step 3: Preprocessing and chunking text...');
      const cleanedText = this.preprocessText(rawText);
      const reductionPct = ((1 - cleanedText.length/rawText.length) * 100).toFixed(0);
      this.logger.log(`🧹 Cleaned: ${cleanedText.length} chars (from ${rawText.length}, ${reductionPct}% noise removed)`);
      
      // Smart chunking: Split by transaction blocks for better accuracy
      const chunks = this.smartChunkByTransactions(cleanedText, bankType);
      this.logger.log(`📦 Split into ${chunks.length} smart chunks (avg ${Math.round(cleanedText.length/chunks.length)} chars each)`);
      
      // Check for existing checkpoint
      let startBatch = 0;
      const allTransactions = [];
      if (fileId) {
        const checkpoint = await this.loadCheckpoint(fileId);
        if (checkpoint) {
          this.logger.log(`🔄 Resuming from checkpoint: batch ${checkpoint.lastBatch + 1}/${Math.ceil(chunks.length/3)}`);
          startBatch = checkpoint.lastBatch + 1;
          allTransactions.push(...checkpoint.transactions);
        }
      }
      
      // Process chunks in parallel batches (3 at a time)
      let systemPrompt: string;
      
      if (isAccountingLedger) {
        // Grand Livre (General Ledger) format
        systemPrompt = `Extract ALL transactions from this Tunisian Grand Livre (General Ledger).

COLUMN STRUCTURE (7 columns):
1. Date (DDMMYY)
2. C.j (journal code - IGNORE)
3. N° pièce (document number - IGNORE THIS!)
4. Mouvement débit (debit amount - READ THIS)
5. Mouvement crédit (credit amount - READ THIS)
6. Solde progressif (running balance - IGNORE)
7. Libellé écriture (description - READ THIS)

CRITICAL RULES:
1. SKIP columns 2 and 3 completely (C.j and N° pièce)
2. Read ONLY column 4 (Mouvement débit) OR column 5 (Mouvement crédit)
3. NEVER read column 6 (Solde progressif)
4. If column 4 has value: amount is NEGATIVE
5. If column 5 has value: amount is POSITIVE
6. Remove ALL spaces from numbers before parsing

EXAMPLES (showing all 7 columns):
- "100125 BANQUE 2 704,000 [empty] 75 516,100 CHQ N°182137 REB CCA"
  Column 3 = "2" (IGNORE!), Column 4 = "704,000" (READ!) → {"amount":-704.000}

- "130125 BANQUE 6 4 562,910 [empty] 63 318,962 CHQ N°182140 WHITE BENCH"
  Column 3 = "6" (IGNORE!), Column 4 = "4 562,910" (READ!) → {"amount":-4562.910}

- "130125 BANQUE 8 8 700,080 [empty] 53 618,882 CHQ N°182141 SUBSCRIBE"
  Column 3 = "8" (IGNORE!), Column 4 = "8 700,080" (READ!) → {"amount":-8700.080}

- "010125 RAN 1 [empty] 76 222,480 76 222,480 ATTIJARI BANK"
  Column 3 = "1" (IGNORE!), Column 5 = "76 222,480" (READ!) → {"amount":76222.480}

Return JSON array: [{"date":"DD/MM/YY","description":"text","amount":number}]`;
      } else {
        // Bank statement (EXTRAIT DE COMPTE) format
        systemPrompt = `Extract ALL transactions from this Tunisian bank statement (EXTRAIT DE COMPTE).

COLUMN STRUCTURE:
Date | Date Valeur | Libellé de l'opération | Débit (TND) | Crédit (TND) | Solde (TND)

CRITICAL RULES:
1. Read "Débit (TND)" and "Crédit (TND)" columns (columns 4 & 5)
2. IGNORE "Solde (TND)" column - this is running balance
3. If "Débit" has value: amount is NEGATIVE (payment out)
4. If "Crédit" has value: amount is POSITIVE (receipt in)
5. Extract date from column 1 (DD/MM/YYYY)
6. Extract description from "Libellé de l'opération" column
7. Tunisian format: comma = decimal (704.000), period = decimal (2.380)
8. Handle multi-line descriptions (combine into one)

EXAMPLES:
- "10/01/2025 | 09/01/2025 | REGLEMENT CHEQUE N 182137 | 704.000 | | 71,214.049" → {"date":"10/01/25","description":"REGLEMENT CHEQUE N 182137","amount":-704.000}
- "24/01/2025 | 27/01/2025 | ENCAISSEMENT CHEQUE 479771 | | 53,015.490 | 74,609.577" → {"date":"24/01/25","description":"ENCAISSEMENT CHEQUE 479771","amount":53015.490}

Return JSON array: [{"date":"DD/MM/YY","description":"text","amount":number,"reference":"code"}]`;
      }
      const BATCH_SIZE = 3;
      
      for (let i = startBatch * BATCH_SIZE; i < chunks.length; i += BATCH_SIZE) {
        const batch = chunks.slice(i, i + BATCH_SIZE);
        this.logger.log(`⚡ Processing batch ${Math.floor(i/BATCH_SIZE) + 1}/${Math.ceil(chunks.length/BATCH_SIZE)} (chunks ${i + 1}-${i + batch.length})...`);
        
        // Process batch in parallel with retry logic
        const batchPromises = batch.map(async (chunk, idx) => {
          const chunkNum = i + idx + 1;
          let retries = 0;
          const MAX_RETRIES = 2;
          
          while (retries <= MAX_RETRIES) {
            try {
              const { content } = await this.openaiService.complete(
                { system: systemPrompt, user: chunk },
                { temperature: 0.05, maxTokens: 4000, timeout: 90000 }
              );
              
              // Handle truncated JSON
              let parsed;
              try {
                parsed = JSON.parse(content);
              } catch (jsonErr) {
                // Try to extract valid transactions from partial JSON
                this.logger.warn(`⚠️ Chunk ${chunkNum} returned invalid JSON, attempting recovery...`);
                const recovered = this.extractJsonFromText(content);
                if (recovered.length > 0) {
                  this.logger.log(`✅ Chunk ${chunkNum}: ${recovered.length} transactions (recovered)`);
                  return recovered;
                }
                throw jsonErr;
              }
              
              const txns = Array.isArray(parsed) ? parsed : (parsed.transactions || []);
              this.logger.log(`✅ Chunk ${chunkNum}: ${txns.length} transactions`);
              return txns;
            } catch (err) {
              if (err.message?.includes('rate') && retries < MAX_RETRIES) {
                // Exponential backoff for rate limit errors
                const delay = Math.pow(2, retries) * 1000;
                this.logger.warn(`⚠️ Chunk ${chunkNum} rate limited, retrying in ${delay}ms...`);
                await new Promise(resolve => setTimeout(resolve, delay));
                retries++;
              } else {
                this.logger.warn(`⚠️ Chunk ${chunkNum} failed: ${err.message}`);
                return [];
              }
            }
          }
          return [];
        });
        
        const batchResults = await Promise.all(batchPromises);
        batchResults.forEach(txns => allTransactions.push(...txns));
        
        // Save checkpoint after each batch
        if (fileId) {
          await this.saveCheckpoint(fileId, Math.floor(i/BATCH_SIZE), allTransactions);
          this.logger.log(`💾 Checkpoint saved: ${allTransactions.length} transactions`);
        }
      }
      
      // Clear checkpoint on success
      if (fileId) {
        await this.clearCheckpoint(fileId);
      }
      
      this.logger.log(`📋 Total extracted: ${allTransactions.length} transactions from ${chunks.length} chunks`);
      
      // Deduplicate transactions (chunks may split/duplicate rows)
      const dedupedTransactions = this.deduplicateTransactions(allTransactions);
      const duplicatesRemoved = allTransactions.length - dedupedTransactions.length;
      if (duplicatesRemoved > 0) {
        this.logger.log(`🔄 Removed ${duplicatesRemoved} duplicate transactions`);
      }
      
      if (dedupedTransactions.length === 0) {
        this.logger.warn('⚠️ No transactions extracted, attempting fallback...');
        return this.fallbackExtraction(rawText, bankType);
      }
      
      // Step 4: Transform and validate
      this.logger.log('🔄 Step 4: Transforming and validating transactions...');
      this.logger.log(`📋 Is accounting ledger: ${isAccountingLedger}`);
      
      // DEBUG: Log first 5 raw transactions before transformation
      this.logger.log('🔍 DEBUG: First 5 raw transactions from LLM:');
      dedupedTransactions.slice(0, 5).forEach((tx, i) => {
        this.logger.log(`  ${i+1}. ${tx.date} | ${tx.description?.substring(0, 40)} | ${tx.amount}`);
      });
      
      const enrichedTransactions = this.transformAndEnrichTransactions(
        dedupedTransactions,
        bankType,
        rawText,
        isAccountingLedger
      );
      
      // DEBUG: Log first 5 transformed transactions
      this.logger.log('🔍 DEBUG: First 5 transformed transactions:');
      enrichedTransactions.slice(0, 5).forEach((tx, i) => {
        this.logger.log(`  ${i+1}. ${tx.date.toISOString().split('T')[0]} | ${tx.description?.substring(0, 40)} | ${tx.amount}`);
      });
      
      const { validTransactions, warnings } = this.validateTunisianTransactions(
        enrichedTransactions,
        bankType
      );
      
      const filteredTransactions = validTransactions.filter(
        tx => this.calculateTransactionConfidence(tx) >= confidenceThreshold
      );
      
      const extractionTime = Date.now() - startTime;
      const stats = this.calculateStatistics(filteredTransactions, { estimatedCost: 0.01, totalTokens: allTransactions.length * 20 }, extractionTime);
      
      this.logExtractionSuccess(stats, bankType, warnings);
      
      return {
        transactions: filteredTransactions,
        metadata: {
          bankType,
          ...stats,
          warnings,
          modelUsed: 'gpt-4o-mini'
        }
      };

    } catch (error) {
      this.logger.error('❌ Extraction failed completely');
      this.logger.error(`Error type: ${error.constructor.name}`);
      this.logger.error(`Error message: ${error.message}`);
      this.logger.error(`Stack trace: ${error.stack?.substring(0, 500)}`);
      throw new Error(`Transaction extraction failed: ${error.message}`);
    }
  }

  // ==================== TRANSFORMATION & ENRICHMENT ====================
  private transformAndEnrichTransactions(
    rawTransactions: any[],
    bankType: BankType,
    sourceText: string,
    isAccountingLedger: boolean
  ): ExtractedTransaction[] {
    
    return rawTransactions.map((raw, index) => {
      try {
        const date = this.parseTunisianDate(raw.date || raw.originalDate);
        let amount = this.normalizeTunisianAmount(raw.amount, bankType);
        
        // CRITICAL FIX: For accounting ledgers, LLM returns SIGNED amounts already
        // Don't apply additional sign logic - use amount as-is
        const type = this.detectTunisianTransactionType(
          raw.description || raw.normalizedDescription,
          amount,
          bankType
        );
        
        // Bank statement only: apply sign based on type
        if (!isAccountingLedger) {
          if (type === 'debit' || type === 'fee') {
            amount = -Math.abs(amount);
          } else if (type === 'credit') {
            amount = Math.abs(amount);
          }
        }
        // For accounting ledger: use amount as-is from LLM (already signed correctly)
        
        const reference = this.extractTunisianReference(
          raw.description,
          raw.reference,
          bankType
        );
        
        const vatInfo = this.calculateTunisianVAT(raw, amount, type);
        
        return {
          id: `txn_${Date.now()}_${index}`,
          date,
          originalDate: raw.originalDate || raw.date,
          description: raw.description,
          normalizedDescription: raw.normalizedDescription || raw.description,
          amount,
          currency: raw.currency || 'TND',
          type,
          subType: raw.subType || this.determineSubType(raw.description, bankType),
          reference,
          balanceAfter: raw.balanceAfter ? this.normalizeTunisianAmount(raw.balanceAfter, bankType) : undefined,
          vatAmount: vatInfo.vatAmount,
          commissionAmount: vatInfo.commissionAmount,
          bankSpecific: {
            bankType,
            operationCode: raw.bankSpecific?.operationCode || this.extractOperationCode(raw.description),
            hasVAT: vatInfo.hasVAT,
            detectedKeywords: this.extractTunisianKeywords(raw.description)
          },
          metadata: {
            extractionMethod: 'llm',
            confidence: this.calculateTransactionConfidence(raw),
            sourceLine: this.findSourceLine(sourceText, raw.description),
            validationFlags: this.generateValidationFlags(raw)
          }
        } as ExtractedTransaction;
        
      } catch (error) {
        this.logger.warn(`Failed to transform transaction ${index}:`, {
          error: error.message,
          raw: JSON.stringify(raw)
        });
        return null;
      }
    }).filter(tx => tx !== null);
  }

  // ==================== TUNISIAN-SPECIFIC PARSERS ====================
  private parseTunisianDate(dateStr: string): Date {
    if (!dateStr) throw new Error('Date string is empty');
    
    // Tunisian date formats in order of likelihood
    const formats = [
      // ISO: 2025-01-15
      { regex: /(\d{4})-(\d{2})-(\d{2})/, handler: (match: RegExpMatchArray) => 
        new Date(`${match[1]}-${match[2]}-${match[3]}`) },
      
      // DD/MM/YYYY (most common in Tunisia)
      { regex: /(\d{2})[\/\-](\d{2})[\/\-](\d{4})/, handler: (match: RegExpMatchArray) => 
        new Date(`${match[3]}-${match[2]}-${match[1]}`) },
      
      // DD/MM/YY
      { regex: /(\d{2})[\/\-](\d{2})[\/\-](\d{2})/, handler: (match: RegExpMatchArray) => {
        const year = parseInt(match[3]) > 50 ? `19${match[3]}` : `20${match[3]}`;
        return new Date(`${year}-${match[2]}-${match[1]}`);
      }},
      
      // Arabic numerals: ٢٠٢٥-٠١-١٥
      { regex: /([\u0660-\u0669]{4})-([\u0660-\u0669]{2})-([\u0660-\u0669]{2})/, 
        handler: (match: RegExpMatchArray) => {
          const toWestern = (arabic: string) => 
            arabic.replace(/[\u0660-\u0669]/g, (d) => 
              String.fromCharCode(d.charCodeAt(0) - 0x0660 + 0x30));
          return new Date(`${toWestern(match[1])}-${toWestern(match[2])}-${toWestern(match[3])}`);
        }
      }
    ];

    for (const format of formats) {
      const match = dateStr.match(format.regex);
      if (match) {
        try {
          const date = format.handler(match);
          if (!isNaN(date.getTime())) {
            return date;
          }
        } catch (e) {
          continue;
        }
      }
    }

    throw new Error(`Unrecognized Tunisian date format: ${dateStr}`);
  }

  private normalizeTunisianAmount(amount: any, bankType: BankType): number {
    if (typeof amount === 'number') {
      return amount;
    }

    const amountStr = String(amount)
      .trim()
      .replace(/[^\d\.,\-\s]/g, '') // Remove currency symbols
      .replace(/\s/g, '') // Remove spaces
      .replace(/د\.ت|DT|TND/gi, ''); // Remove currency text

    // Preserve sign
    const isNegative = amountStr.startsWith('-');
    const absAmountStr = amountStr.replace('-', '');

    // Convert Arabic numerals to Western
    const western = absAmountStr.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => 
      String.fromCharCode(d.charCodeAt(0) - 0x0660 + 0x30));

    // Attijari format: "2.380" means 2.38 TND (point is decimal separator)
    // Count decimal places: if 3 digits after point, it's decimal (not thousands)
    let normalized;
    if (bankType === 'attijari') {
      // Attijari uses point as decimal: "2.380" = 2.38 TND
      normalized = western.replace(',', '');
    } else {
      // ATB/BIAT: detect format by position of separators
      if (western.includes(',') && western.includes('.')) {
        if (western.indexOf('.') < western.indexOf(',')) {
          normalized = western.replace('.', '').replace(',', '.');
        } else {
          normalized = western.replace(',', '');
        }
      } else if (western.includes(',')) {
        normalized = western.replace(',', '.');
      } else {
        normalized = western;
      }
    }

    const result = parseFloat(normalized);
    if (isNaN(result)) {
      throw new Error(`Invalid Tunisian amount format: ${amount}`);
    }

    return isNegative ? -result : result;
  }

  private detectTunisianTransactionType(
    description: string,
    amount: number,
    bankType: BankType
  ): 'debit' | 'credit' | 'fee' | 'transfer' {
    const desc = (description || '').toLowerCase();
    
    // Tunisian banking keywords
    const debitKeywords = [
      'reglement', 'retrait', 'paiement', 'prelevement', 'debit', 'سحب',
      'cheque emis', 'chèque émis', 'شيك مسحوب', 'paiement chq', 'paiement effet'
    ];
    
    const creditKeywords = [
      'encaissement', 'depot', 'remise', 'credit', 'إيداع', 'حوالة وارد',
      'cheque recu', 'chèque reçu', 'شيك مودع', 'virement recu', 'escompte effet'
    ];
    
    const feeKeywords = [
      'commission', 'com', 'agios', 'frais', 'عمولة', 'tva',
      'com+tva', 'offre rezki', 'frais visa'
    ];
    
    const transferKeywords = [
      'virement', 'vir', 'حوالة', 'transfert'
    ];

    // Check keywords FIRST (more reliable than amount sign)
    if (feeKeywords.some(keyword => desc.includes(keyword))) {
      return 'fee';
    }
    
    if (transferKeywords.some(keyword => desc.includes(keyword))) {
      return 'transfer';
    }
    
    if (debitKeywords.some(keyword => desc.includes(keyword))) {
      return 'debit';
    }
    
    if (creditKeywords.some(keyword => desc.includes(keyword))) {
      return 'credit';
    }

    // Fallback: Use amount sign (negative = debit in Tunisian banking)
    return amount < 0 ? 'debit' : 'credit';
  }

  private extractTunisianReference(
    description: string,
    rawReference: string,
    bankType: BankType
  ): string | undefined {
    // Try raw reference first
    if (rawReference) {
      return rawReference.replace(/\s/g, '');
    }
    
    // Extract from description using Tunisian patterns
    const patterns = [
      // Attijari: "REGLEMENT CHEQUE N 182137"
      /(?:CHEQUE|CHQ|CHÈQUE|شيك)[\sN°]*(\d{4,})/i,
      
      // ATB: "سحب بواسطة الشيك رقم 123456"
      /رقم[\s]*(\d{4,})/i,
      
      // BIAT: "CHEQUE EMIS 456789"
      /(?:EMIS|EMISE|مسحوب)[\s]*(\d{4,})/i,
      
      // General cheque numbers
      /\b\d{6,}\b/, // 6+ digit numbers are likely references
      
      // Operation codes
      /(?:ENC|VIR|PRL)[\s]*(\d{4,})/i
    ];
    
    const fullText = description || '';
    for (const pattern of patterns) {
      const match = fullText.match(pattern);
      if (match && match[1]) {
        return match[1];
      } else if (match && match[0]) {
        return match[0].replace(/\D/g, ''); // Extract only digits
      }
    }
    
    return undefined;
  }

  private calculateTunisianVAT(
    raw: any,
    amount: number,
    type: string
  ): { vatAmount: number; commissionAmount: number; hasVAT: boolean } {
    // Tunisian VAT is 19%
    const TUNISIAN_VAT_RATE = 0.19;
    
    // Only fees might have VAT in Tunisia
    if (type !== 'fee') {
      return { vatAmount: 0, commissionAmount: amount, hasVAT: false };
    }
    
    // Check if description indicates VAT
    const desc = (raw.description || '').toLowerCase();
    const hasVAT = desc.includes('tva') || desc.includes('com+tva');
    
    if (!hasVAT) {
      return { vatAmount: 0, commissionAmount: amount, hasVAT: false };
    }
    
    // Calculate VAT (commission = amount / 1.19, VAT = commission * 0.19)
    const commissionAmount = amount / (1 + TUNISIAN_VAT_RATE);
    const vatAmount = commissionAmount * TUNISIAN_VAT_RATE;
    
    return {
      vatAmount: Math.round(vatAmount * 100) / 100,
      commissionAmount: Math.round(commissionAmount * 100) / 100,
      hasVAT: true
    };
  }

  // ==================== VALIDATION ====================
  private validateTunisianTransactions(
    transactions: ExtractedTransaction[],
    bankType: BankType
  ): { validTransactions: ExtractedTransaction[]; warnings: string[] } {
    const warnings: string[] = [];
    const validTransactions: ExtractedTransaction[] = [];
    
    for (let i = 0; i < transactions.length; i++) {
      const tx = transactions[i];
      let isValid = true;
      
      // 1. Date validation
      if (!tx.date || isNaN(tx.date.getTime())) {
        warnings.push(`Transaction ${i}: Invalid date`);
        isValid = false;
      }
      
      // 2. Amount validation for Tunisian banks
      if (tx.amount === undefined || tx.amount === null) {
        warnings.push(`Transaction ${i}: Missing amount`);
        isValid = false;
      } else if (Math.abs(tx.amount) > 1000000) {
        // Suspiciously large amount for Tunisia
        warnings.push(`Transaction ${i}: Amount ${tx.amount} seems unusually large`);
      }
      
      // 3. Currency validation
      if (tx.currency !== 'TND') {
        warnings.push(`Transaction ${i}: Non-TND currency detected: ${tx.currency}`);
      }
      
      // 4. Bank-specific validations
      switch (bankType) {
        case 'attijari':
          // Attijari: Check for proper commission format
          if (tx.type === 'fee' && !tx.description?.includes('COM')) {
            warnings.push(`Transaction ${i}: Attijari fee missing 'COM' prefix`);
          }
          break;
        case 'atb':
          // ATB: Check for Arabic text
          if (!/[\u0600-\u06FF]/.test(tx.description || '')) {
            warnings.push(`Transaction ${i}: ATB transaction missing Arabic text`);
          }
          break;
      }
      
      if (isValid) {
        validTransactions.push(tx);
      }
    }
    
    // 5. Chronological order check
    for (let i = 1; i < validTransactions.length; i++) {
      if (validTransactions[i].date < validTransactions[i - 1].date) {
        warnings.push(`Transactions out of order at index ${i}`);
      }
    }
    
    // 6. Balance progression check (if balances available)
    const transactionsWithBalance = validTransactions.filter(tx => tx.balanceAfter !== undefined);
    if (transactionsWithBalance.length > 1) {
      for (let i = 1; i < transactionsWithBalance.length; i++) {
        const prev = transactionsWithBalance[i - 1];
        const curr = transactionsWithBalance[i];
        const expected = (prev.balanceAfter || 0) + curr.amount;
        
        if (Math.abs((curr.balanceAfter || 0) - expected) > 0.01) {
          warnings.push(`Balance mismatch at transaction ${i}: expected ${expected}, got ${curr.balanceAfter}`);
        }
      }
    }
    
    return { validTransactions, warnings };
  }

  // ==================== HELPER METHODS ====================
  private determineSubType(description: string, bankType: BankType): string {
    const desc = (description || '').toLowerCase();
    
    if (/cheque|chèque|chq|شيك/i.test(desc)) {
      return 'check';
    } else if (/virement|vir|حوالة/i.test(desc)) {
      return 'transfer';
    } else if (/carte|visa|mastercard/i.test(desc)) {
      return 'card';
    } else if (/cnss/i.test(desc)) {
      return 'social_security';
    } else if (/salaire/i.test(desc)) {
      return 'salary';
    } else if (/commission|com|عمولة/i.test(desc)) {
      return 'bank_commission';
    }
    
    return 'other';
  }

  private extractOperationCode(description: string): string | undefined {
    const patterns = [
      /ENC\s*(\d+)/i,
      /VIR\s*(\d+)/i,
      /PRL\s*(\d+)/i,
      /OP\s*(\d+)/i
    ];
    
    for (const pattern of patterns) {
      const match = (description || '').match(pattern);
      if (match) {
        return match[0];
      }
    }
    
    return undefined;
  }

  private extractTunisianKeywords(description: string): string[] {
    const keywords = [];
    const desc = (description || '').toLowerCase();
    
    if (/cheque|chèque|chq|شيك/i.test(desc)) keywords.push('check');
    if (/virement|vir|حوالة/i.test(desc)) keywords.push('transfer');
    if (/commission|com|عمولة|frais|agios/i.test(desc)) keywords.push('fee');
    if (/tva/i.test(desc)) keywords.push('vat');
    if (/carte|visa|mastercard/i.test(desc)) keywords.push('card');
    if (/cnss/i.test(desc)) keywords.push('social_security');
    if (/salaire/i.test(desc)) keywords.push('salary');
    if (/encaissement|remise|depot|إيداع/i.test(desc)) keywords.push('deposit');
    if (/reglement|paiement|retrait|سحب/i.test(desc)) keywords.push('payment');
    
    return keywords;
  }

  private findSourceLine(sourceText: string, description: string): number {
    if (!description) return -1;
    
    const lines = sourceText.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(description.substring(0, 30))) {
        return i;
      }
    }
    
    return -1;
  }

  private generateValidationFlags(raw: any): string[] {
    const flags = [];
    
    if (!raw.date) flags.push('MISSING_DATE');
    if (!raw.description) flags.push('MISSING_DESCRIPTION');
    if (!raw.amount && raw.amount !== 0) flags.push('MISSING_AMOUNT');
    
    if (raw.amount && Math.abs(raw.amount) < 0.01) {
      flags.push('ZERO_AMOUNT');
    }
    
    if (raw.description && raw.description.length > 200) {
      flags.push('LONG_DESCRIPTION');
    }
    
    return flags;
  }

  private calculateTransactionConfidence(raw: any): number {
    let confidence = 1.0;
    
    // Penalize missing critical fields
    if (!raw.date) confidence -= 0.4;
    if (!raw.description) confidence -= 0.3;
    if (raw.amount === undefined || raw.amount === null) confidence -= 0.5;
    
    // Penalize suspicious values
    if (raw.amount && Math.abs(raw.amount) < 0.01) confidence -= 0.2;
    if (raw.description && raw.description.length > 500) confidence -= 0.1;
    
    // Bonus for complete data
    if (raw.date && raw.description && raw.amount !== undefined) confidence += 0.1;
    if (raw.reference) confidence += 0.05;
    if (raw.balanceAfter !== undefined) confidence += 0.05;
    
    return Math.max(0, Math.min(1, confidence));
  }

  private calculateStatistics(
    transactions: ExtractedTransaction[],
    usage: any,
    extractionTime: number
  ) {
    const totalAmount = transactions.reduce((sum, tx) => sum + tx.amount, 0);
    const debits = transactions.filter(tx => tx.amount < 0);
    const credits = transactions.filter(tx => tx.amount > 0);
    const fees = transactions.filter(tx => tx.type === 'fee');
    
    const averageConfidence = transactions.length > 0 
      ? transactions.reduce((sum, tx) => sum + (tx.metadata.confidence || 0), 0) / transactions.length
      : 0;
    
    return {
      totalExtracted: transactions.length,
      totalAmount,
      debitCount: debits.length,
      creditCount: credits.length,
      feeCount: fees.length,
      averageConfidence,
      extractionTime,
      cost: usage?.estimatedCost || 0,
      tokenUsage: usage?.totalTokens || 0
    };
  }

  private logExtractionSuccess(
    stats: any,
    bankType: BankType,
    warnings: string[]
  ) {
    this.logger.log(
      `✅ Successfully extracted ${stats.totalExtracted} transactions ` +
      `from ${bankType.toUpperCase()} bank statement\n` +
      `📊 Stats: ${stats.debitCount} debits, ${stats.creditCount} credits, ${stats.feeCount} fees\n` +
      `🎯 Avg confidence: ${(stats.averageConfidence * 100).toFixed(1)}% ` +
      `⏱️ Time: ${stats.extractionTime}ms ` +
      `💰 Cost: $${stats.cost.toFixed(6)}\n` +
      (warnings.length > 0 ? `⚠️ Warnings: ${warnings.length}` : '✅ No warnings')
    );
  }

  private async fallbackExtraction(
    rawText: string,
    bankType: BankType
  ): Promise<ExtractionResult> {
    this.logger.warn('Using fallback extraction method');
    
    // Implement basic regex extraction as fallback
    const fallbackTxns = this.extractWithRegex(rawText, bankType);
    
    return {
      transactions: fallbackTxns,
      metadata: {
        bankType,
        totalExtracted: fallbackTxns.length,
        totalAmount: fallbackTxns.reduce((sum, tx) => sum + tx.amount, 0),
        debitCount: fallbackTxns.filter(tx => tx.amount < 0).length,
        creditCount: fallbackTxns.filter(tx => tx.amount > 0).length,
        feeCount: fallbackTxns.filter(tx => tx.type === 'fee').length,
        averageConfidence: 0.5, // Low confidence for fallback
        extractionTime: 0,
        cost: 0,
        tokenUsage: 0,
        warnings: ['Used fallback regex extraction'],
        modelUsed: 'regex_fallback'
      }
    };
  }

  private preprocessText(text: string): string {
    // AGGRESSIVE NOISE FILTERING
    let cleaned = text;
    
    // Remove headers/footers (common patterns)
    cleaned = cleaned.replace(/Grand Livre G\u00e9n\u00e9ral.*?\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2}/g, '');
    cleaned = cleaned.replace(/Date.*?\u00e9cr\..*?Jrnl.*?Libell\u00e9.*?R\u00e9f\. pi\u00e8ce.*?Let\..*?D\u00e9bit.*?Cr\u00e9dit.*?Solde cumul\u00e9/g, '');
    cleaned = cleaned.replace(/Page \d+ \/ \d+/g, '');
    cleaned = cleaned.replace(/\u00a9.*?\d{4}/g, ''); // Copyright
    cleaned = cleaned.replace(/www\.[\w.-]+/g, ''); // URLs
    
    // Remove repeated headers
    cleaned = cleaned.replace(/(DATE.*?VALEUR.*?DEST.*?CREDIT.*?DEBIT.*?SOLDE)/gi, '');
    
    // Remove page numbers and footers
    cleaned = cleaned.replace(/^\d+\s*$/gm, '');
    
    // Normalize whitespace
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
    
    return cleaned;
  }

  private smartChunkByTransactions(text: string, bankType: BankType): string[] {
    // Split by transaction patterns instead of arbitrary character count
    const lines = text.split(/\n/);
    const chunks: string[] = [];
    let currentChunk = '';
    const MAX_CHUNK_SIZE = 4000; // Slightly larger chunks for better context
    
    for (const line of lines) {
      // Check if line looks like a transaction (has date pattern)
      const hasDate = /\d{2}[\/\-]\d{2}[\/\-]\d{2,4}/.test(line);
      
      if (currentChunk.length + line.length > MAX_CHUNK_SIZE && hasDate) {
        // Start new chunk at transaction boundary
        if (currentChunk.trim()) {
          chunks.push(currentChunk.trim());
        }
        currentChunk = line + '\n';
      } else {
        currentChunk += line + '\n';
      }
    }
    
    // Add last chunk
    if (currentChunk.trim()) {
      chunks.push(currentChunk.trim());
    }
    
    // If no smart chunking worked, fall back to character-based
    if (chunks.length === 0 || chunks.length === 1 && chunks[0].length > 10000) {
      const FALLBACK_SIZE = 4000;
      chunks.length = 0;
      for (let i = 0; i < text.length; i += FALLBACK_SIZE) {
        chunks.push(text.substring(i, i + FALLBACK_SIZE));
      }
    }
    
    return chunks;
  }

  private deduplicateTransactions(transactions: any[]): any[] {
    const seen = new Map();
    const deduped = [];
    
    for (const tx of transactions) {
      // Create unique key from date + reference + amount
      const key = `${tx.date}|${tx.reference || ''}|${tx.amount}`;
      if (!seen.has(key)) {
        seen.set(key, true);
        deduped.push(tx);
      }
    }
    
    return deduped;
  }

  private extractJsonFromText(text: string): any[] {
    this.logger.debug('🔍 Attempting to extract JSON objects from text...');
    
    // Try to find transaction objects even in malformed JSON
    const transactionPattern = /\{[^{}]*"date"[^{}]*"description"[^{}]*"amount"[^{}]*\}/g;
    const matches = text.match(transactionPattern);
    
    if (!matches || matches.length === 0) {
      this.logger.warn('⚠️ No transaction objects found in text');
      return [];
    }
    
    this.logger.log(`✅ Found ${matches.length} potential transaction objects`);
    
    const transactions = [];
    for (const match of matches) {
      try {
        // Try to fix common JSON issues
        let fixed = match
          .replace(/,\s*([}\]])/g, '$1') // Remove trailing commas
          .replace(/([{,])\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":'); // Quote unquoted keys
        
        const parsed = JSON.parse(fixed);
        if (parsed.date && parsed.description && parsed.amount !== undefined) {
          transactions.push(parsed);
        }
      } catch (e) {
        this.logger.debug(`⚠️ Failed to parse transaction object: ${e.message}`);
      }
    }
    
    this.logger.log(`✅ Successfully extracted ${transactions.length} valid transactions`);
    return transactions;
  }

  private extractWithRegex(text: string, bankType: BankType): ExtractedTransaction[] {
    this.logger.log('🔍 Using regex extraction for bank type: ' + bankType);
    
    // Enhanced regex patterns for Tunisian banks
    const patterns = {
      attijari: /(\d{2}\/\d{2}\/\d{2,4})\s+([^\n]{10,100})\s+([-]?\d+[\.,]\d{3})\s+([-]?\d+[\.,]\d{3})/g,
      atb: /(\d{2}[\/\-]\d{2}[\/\-]\d{2,4})\s+([^\n]{10,100})\s+([-]?[\d\.,]+)/g,
      general: /(\d{2}[\/\-]\d{2}[\/\-]\d{2,4})\s+([^\n]{10,100})\s+([-]?[\d\.,]+)/g
    };
    
    const pattern = patterns[bankType as keyof typeof patterns] || patterns.general;
    const matches = [...text.matchAll(pattern)];
    
    this.logger.log(`✅ Regex found ${matches.length} potential transactions`);
    
    return matches.slice(0, 100).map((match, index) => {
      try {
        return {
          id: `fallback_${Date.now()}_${index}`,
          date: this.parseTunisianDate(match[1]),
          originalDate: match[1],
          description: match[2]?.trim() || `Transaction ${index + 1}`,
          normalizedDescription: match[2]?.trim() || `Transaction ${index + 1}`,
          amount: this.normalizeTunisianAmount(match[3], bankType),
          currency: 'TND',
          type: parseFloat(match[3].replace(/[^\d.-]/g, '')) < 0 ? 'debit' : 'credit',
          subType: 'other',
          balanceAfter: match[4] ? this.normalizeTunisianAmount(match[4], bankType) : undefined,
          metadata: {
            extractionMethod: 'regex_fallback',
            confidence: 0.5,
            sourceLine: -1,
            validationFlags: ['FALLBACK_EXTRACTION']
          }
        } as ExtractedTransaction;
      } catch (e) {
        this.logger.warn(`Failed to parse regex match ${index}: ${e.message}`);
        return null;
      }
    }).filter(tx => tx !== null);
  }

  // ==================== CHECKPOINT PERSISTENCE ====================
  private async saveCheckpoint(fileId: string, lastBatch: number, transactions: any[]): Promise<void> {
    try {
      const checkpointData = JSON.stringify({
        lastBatch,
        transactionCount: transactions.length,
        timestamp: new Date().toISOString()
      });
      
      // Store checkpoint in path field temporarily (unused during processing)
      await this.prisma.uploadedFile.update({
        where: { id: fileId },
        data: { 
          status: `processing_batch_${lastBatch}`,
        }
      });
      
      // Store actual transactions in memory cache
      this.checkpointCache.set(fileId, transactions);
    } catch (err) {
      this.logger.warn(`Failed to save checkpoint: ${err.message}`);
    }
  }

  private checkpointCache = new Map<string, any[]>();

  private async loadCheckpoint(fileId: string): Promise<{ lastBatch: number; transactions: any[] } | null> {
    try {
      const file = await this.prisma.uploadedFile.findUnique({
        where: { id: fileId },
        select: { status: true }
      });
      
      if (file?.status?.startsWith('processing_batch_')) {
        const lastBatch = parseInt(file.status.replace('processing_batch_', ''));
        const transactions = this.checkpointCache.get(fileId) || [];
        
        if (!isNaN(lastBatch)) {
          this.logger.log(`📂 Loaded checkpoint: batch ${lastBatch}, ${transactions.length} transactions`);
          return { lastBatch, transactions };
        }
      }
    } catch (err) {
      this.logger.warn(`Failed to load checkpoint: ${err.message}`);
    }
    return null;
  }

  private async clearCheckpoint(fileId: string): Promise<void> {
    try {
      this.checkpointCache.delete(fileId);
    } catch (err) {
      this.logger.warn(`Failed to clear checkpoint: ${err.message}`);
    }
  }
}