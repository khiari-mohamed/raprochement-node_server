// D:\house_md\rapprochement-app\server\src\llm\prompts\prompt-builder.ts
import { BankType, ExtractionOptions, MatchingOptions } from '../interfaces/transaction.interface';

export class SmartPromptBuilder {
  // ==================== BANK DETECTION ====================
  static detectBankType(rawText: string): BankType {
    const patterns = {
      attijari: [
        /EXTRAIT DE COMPTE.*ATTIJARI/i,
        /ATTIJARI BANK/i,
        /REGLEMENT CHEQUE N\s+\d+/i,
        /COM\+TVA.*REM ENC/i
      ],
      atb: [
        /ARAB TUNISIAN BANK/i,
        /ATB/i,
        /د\.ت/,
        /سحب|إيداع|حوالة/i,
        /PAIEMENT.*CARTE/i
      ],
      biat: [
        /BIAT/i,
        /BANQUE INTERNATIONALE ARABE/i,
        /CHEQUE EMIS/i,
        /VIREMENT RECU/i,
        /AGIOS/i
      ],
      bna: [
        /BNA/i,
        /BANQUE NATIONALE AGRICOLE/i,
        /OPERATION/i,
        /MOUVEMENT/i,
        /PRELEVEMENT/i
      ],
      bte: [
        /BTE/i,
        /BANQUE DE TUNISIE/i,
        /TUNISIAN BANK/i
      ]
    };

    for (const [bank, regexes] of Object.entries(patterns)) {
      if (regexes.some(regex => regex.test(rawText))) {
        return bank as BankType;
      }
    }
    
    return 'auto'; // Auto-detect mode
  }

  // ==================== UNIVERSAL EXTRACTION PROMPT ====================
  static buildUniversalExtractionPrompt(
    rawText: string, 
    detectedBank: BankType = 'auto',
    options: ExtractionOptions = {}
  ): string {
    const bankContext = this.getEnhancedBankContext(detectedBank, rawText);
    const languageContext = this.detectLanguageContext(rawText);
    const formatExamples = this.getFormatExamples(detectedBank);
    const amountNormalization = this.getAmountNormalizationRules();

    return `You are an expert in Tunisian bank statement processing with 15 years of experience.

${bankContext}

${languageContext}

CRITICAL TUNISIAN BANKING KNOWLEDGE:
1. CURRENCY: Tunisian Dinar (د.ت / DT / TND) - always convert to TND
2. VAT: Tunisian VAT is 19% on commissions (COM+TVA means commission + 19% VAT)
3. DATES: Multiple formats exist in Tunisia:
   - DD/MM/YYYY (most common)
   - DD-MM-YYYY
   - YYYY-MM-DD (ISO)
   - French: "le 15 janvier 2025"
   - Arabic: "٢٠٢٥-٠١-١٥"
4. COMMISSIONS: Banks charge commissions on:
   - Cheque encaissement (check deposit)
   - Virements (transfers)
   - Prélèvements (direct debits)
   - Carte bancaire (card payments)

${amountNormalization}

EXTRACTION RULES:
1. Extract ALL financial movements including commissions and fees
2. Convert all dates to ISO 8601: YYYY-MM-DD
3. Amounts: Negative for DEBITS (outflows), Positive for CREDITS (inflows)
4. Type detection from keywords:
   - DEBIT: "REGLEMENT", "RETRAIT", "PAIEMENT", "PRELEVEMENT", "DEBIT", "سحب"
   - CREDIT: "ENCAISSEMENT", "DEPOT", "REMISE", "CREDIT", "إيداع", "حوالة وارد"
   - FEE: "COMMISSION", "AGIOS", "FRAIS", "COM+TVA", "عمولة"
   - TRANSFER: "VIREMENT", "VIR", "حوالة"
5. Reference extraction:
   - Cheque: "CHEQUE", "CHQ", "CHÈQUE", "شيك"
   - Transfer: "VIR", "VIREMENT", "حوالة"
   - Card: "CARTE", "VISA", "MASTERCARD"
6. Tunisian-specific handling:
   - "COM+TVA / REM ENC XXXXX" = Commission + VAT for check deposit
   - "FRAIS VISA" = Visa card fees
   - "OFFRE REZKI PM" = Monthly banking package fee
   - "CNSS" = Social security payments (common in Tunisia)
   - "TVA" = Value Added Tax (19%)

${formatExamples}

BANK STATEMENT TEXT (first 15,000 characters):
${rawText.substring(0, 15000)}

OUTPUT FORMAT (STRICT JSON ARRAY):
[
  {
    "date": "2025-01-02",                     // REQUIRED: ISO date
    "originalDate": "02/01/2025",             // Original date format
    "description": "COM+TVA / REM ENC 875943", // Original description
    "normalizedDescription": "Commission check deposit 875943", // Cleaned
    "amount": -2.38,                          // REQUIRED: Negative for debit
    "type": "fee",                            // debit|credit|fee|transfer
    "subType": "bank_commission",             // Optional: More specific
    "currency": "TND",                        // Always TND for Tunisia
    "reference": "875943",                    // Check/transaction reference
    "balanceAfter": 71918.049,                // If available in statement
    "bankSpecific": {
      "bank": "attijari",
      "operationCode": "ENC",
      "hasVAT": true,
      "vatAmount": 0.38                       // 19% of 2.00 commission
    }
  }
]

IMPORTANT: 
- Include ALL transactions including commissions and fees
- Convert Arabic numbers to Western numerals: ١٢٣ → 123
- Handle mixed French/Arabic text
- Skip headers, footers, page numbers
- Validate amount consistency

Return ONLY the JSON array, no explanations, no markdown.`;
  }

  // ==================== ENHANCED BANK CONTEXTS ====================
  private static getEnhancedBankContext(bankType: BankType, sampleText: string): string {
    const contexts = {
      attijari: `BANK: Attijari Bank Tunisia (French format)
COMMON PATTERNS:
• "REGLEMENT CHEQUE N 123456" = Check payment (negative amount)
• "ENCAISSEMENT CHEQUE 123456" = Check deposit (positive amount) 
• "COM+TVA / REM ENC 123456" = Commission + VAT for check deposit
• "VIR MULTIPLE 006464" = Multiple salary transfer
• "OFFRE REZKI PM" = Monthly banking package
• "FRAIS VISA" = Visa card fees
• Amount format: "2.380" (point as decimal separator)
• Balance column usually present`,

      atb: `BANK: Arab Tunisian Bank (ATB) - Arabic/French mix
COMMON PATTERNS:
• "سحب بواسطة الشيك" = Withdrawal by check (Arabic)
• "إيداع شيك" = Check deposit (Arabic)
• "حوالة صادرة" = Outgoing transfer (Arabic)
• "حوالة واردة" = Incoming transfer (Arabic)
• "PAIEMENT PAR CARTE" = Card payment (French)
• "عمولة" = Commission (Arabic)
• Currency: "د.ت" or "DT"
• Amount format: "1,500.00" or "١٬٥٠٠٫٠٠" (Arabic numerals)`,

      biat: `BANK: BIAT - International Arab Bank
COMMON PATTERNS:
• "CHEQUE EMIS" = Issued check
• "VIREMENT RECU" = Received transfer
• "RETRAIT GUICHET" = Counter withdrawal
• "AGIOS" = Bank fees/interest
• "COMMISSION DE TENUE" = Account maintenance fee
• Often uses table format with Date/Description/Debit/Credit/Balance columns`,

      bna: `BANK: BNA - National Agricultural Bank
COMMON PATTERNS:
• "OPERATION DIVERSES" = Various operations
• "PRELEVEMENT AUTOMATIQUE" = Automatic debit
• "REMISE DE EFFETS" = Bill collection
• "COMMISSION D'INTERVENTION" = Intervention commission
• Often has separate Debit and Credit columns`,

      auto: `BANK: Auto-detected Tunisian Bank
ANALYSIS OF PROVIDED TEXT:
${this.analyzeTextFormat(sampleText.substring(0, 500))}

DETECTED CHARACTERISTICS:
- Language mix: ${this.detectLanguages(sampleText)}
- Date format: ${this.detectDateFormat(sampleText)}
- Amount format: ${this.detectAmountFormat(sampleText)}
- Currency symbol: ${this.detectCurrency(sampleText)}

PROCESSING STRATEGY: Universal Tunisian bank parser`
    };

    return contexts[bankType] || contexts.auto;
  }

  // ==================== SMART MATCHING PROMPT ====================
  static buildSmartMatchingPrompt(
    bankTransaction: any,
    candidateAccountingEntries: any[],
    ragContext?: any,
    options: MatchingOptions = {}
  ): string {
    const bankInfo = this.analyzeTransaction(bankTransaction);
    const candidatesInfo = this.formatCandidates(candidateAccountingEntries);
    const historicalContext = ragContext ? this.buildRAGContext(ragContext) : '';
    const matchingRules = this.getMatchingRulesForType(bankTransaction.type);

    return `You are a Tunisian bank reconciliation specialist matching bank transactions with accounting entries.

${bankInfo}

${candidatesInfo}

${historicalContext}

${matchingRules}

TUNISIAN ACCOUNTING CONTEXT:
1. Bank account in accounting is usually 52XXX or 53XXX
2. Commission accounts: 627000 "Commissions bancaires"
3. VAT accounts: 445XX "TVA" 
4. Common Tunisian accounting practices:
   - "CHQ N°123456" = Check number 123456
   - "COMMISSION BANCAIRE" = Bank commission
   - "VIREMENT" = Transfer
   - "CNSS" = Social security
   - "TVA DEDUCTIBLE" = Deductible VAT

MATCHING STRATEGY (in order of priority):
1. EXACT MATCH: Same amount (±0.01), same date, semantic match
2. GROUP MATCH: Bank transaction splits into multiple accounting entries (sum matches)
3. FEE ADJUSTMENT: Bank amount includes fee not in accounting (common for cheques)
4. DATE OFFSET: Value date vs accounting date (1-3 day difference common)
5. SEMANTIC MATCH: Different descriptions but same meaning

CONFIDENCE SCORING:
• 0.95-1.00: Exact match (amount, date, reference)
• 0.85-0.94: Strong match (amount match, semantic similarity)
• 0.70-0.84: Probable match (amount close, date close)
• 0.60-0.69: Possible match (needs verification)
• < 0.60: Unlikely match

OUTPUT FORMAT (STRICT JSON):
{
  "matches": [
    {
      "accountingIndex": 0,
      "confidence": 0.98,
      "matchType": "exact",
      "reasoning": "Amount exact match, cheque number 182137 matches",
      "amountDifference": 0.00,
      "dateDifference": 0
    }
  ],
  "groupMatches": [
    {
      "accountingIndices": [1, 2, 3],
      "totalAmount": -1500.00,
      "confidence": 0.92,
      "reasoning": "Bank transaction splits into 3 accounting entries"
    }
  ],
  "overallConfidence": 0.95,
  "needsVerification": false,
  "suggestedAccountingEntry": null or {
    "description": "Suggested entry if not found",
    "accountCode": "627000",
    "amount": -2.38
  }
}

Return ONLY the JSON object.`;
  }

  // ==================== VALIDATION & CORRECTION ====================
  static buildValidationAndCorrectionPrompt(
    extractedTransactions: any[],
    bankType: BankType
  ): string {
    return `Validate and correct extracted Tunisian bank transactions.

BANK TYPE: ${bankType.toUpperCase()}

EXTRACTED TRANSACTIONS:
${JSON.stringify(extractedTransactions, null, 2)}

VALIDATION RULES FOR ${bankType.toUpperCase()}:
${this.getValidationRules(bankType)}

COMMON ERRORS TO CHECK:
1. Date parsing errors (Tunisian date formats)
2. Amount sign confusion (debit vs credit)
3. Missing commissions or fees
4. Arabic numeral conversion errors
5. Balance calculation inconsistencies
6. Duplicate entries
7. Mis-categorized transaction types

CORRECTION INSTRUCTIONS:
- Fix any date format issues
- Correct amount signs if wrong
- Add missing transaction details
- Remove duplicates
- Ensure balance progression is logical

OUTPUT FORMAT (STRICT JSON):
{
  "validatedTransactions": [
    // Corrected transactions
  ],
  "correctionsMade": [
    {
      "originalIndex": 0,
      "field": "amount",
      "from": -1500.00,
      "to": 1500.00,
      "reason": "Was deposit not withdrawal"
    }
  ],
  "validationScore": 0.95,
  "issuesFound": ["issue1", "issue2"],
  "suggestions": ["suggestion1"]
}`;
  }

  // ==================== HELPER METHODS ====================
  private static detectLanguageContext(text: string): string {
    const hasArabic = /[\u0600-\u06FF]/.test(text);
    const hasFrench = /[éèêëàâäôöûüçÉÈÊËÀÂÄÔÖÛÜÇ]/.test(text);
    
    if (hasArabic && hasFrench) {
      return 'LANGUAGE: Mixed Arabic/French (common in ATB, BIAT) - Handle both scripts.';
    } else if (hasArabic) {
      return 'LANGUAGE: Arabic text - Convert Arabic numerals to Western: ٠١٢٣٤٥٦٧٨٩ → 0123456789';
    } else if (hasFrench) {
      return 'LANGUAGE: French text - Standard Tunisian banking French.';
    }
    
    return 'LANGUAGE: Primarily French with possible Arabic terms.';
  }

  private static getAmountNormalizationRules(): string {
    return `AMOUNT NORMALIZATION RULES:
1. Tunisian Dinar amounts:
   - "2.380" → 2.38
   - "1,500.00" → 1500.00
   - "١٬٥٠٠٫٠٠" → 1500.00 (Arabic numerals)
   - "2 380" → 2380.00
   - "د.ت 1,500.00" → 1500.00
2. Sign determination:
   - Debit column or negative movement: Negative amount
   - Credit column or positive movement: Positive amount
   - If unsure: Use context from description`;
  }

  private static getFormatExamples(bankType: BankType): string {
    const examples = {
      attijari: `ATTIJARI EXAMPLES:
Input: "02/01/2025 02/01/2025 COM+TVA / REM ENC 875943 2.380 71,918.049"
Output: {"date": "2025-01-02", "description": "COM+TVA / REM ENC 875943", "amount": -2.38, "type": "fee"}

Input: "10/01/2025 09/01/2025 REGLEMENT CHEQUE N 182137 704.000 71,214.049"
Output: {"date": "2025-01-10", "description": "REGLEMENT CHEQUE N 182137", "amount": -704.00, "type": "debit", "reference": "182137"}`,

      atb: `ATB EXAMPLES (Arabic/French mix):
Input: "15/01/2025 سحب بواسطة الشيك رقم 123456 -1,500.00 د.ت"
Output: {"date": "2025-01-15", "description": "سحب بواسطة الشيك رقم 123456", "amount": -1500.00, "type": "debit", "reference": "123456"}

Input: "2025-01-20 إيداع شيك رقم 789012 +3,200.00 DT"
Output: {"date": "2025-01-20", "description": "إيداع شيك رقم 789012", "amount": 3200.00, "type": "credit", "reference": "789012"}`,

      biat: `BIAT EXAMPLES:
Input: "15/01/2025 | CHEQUE EMIS 456789 | 1,200.00 | 45,320.50"
Output: {"date": "2025-01-15", "description": "CHEQUE EMIS 456789", "amount": -1200.00, "type": "debit", "reference": "456789"}

Input: "20/01/2025 | VIREMENT RECU REF123 | 5,000.00 | 50,320.50"
Output: {"date": "2025-01-20", "description": "VIREMENT RECU REF123", "amount": 5000.00, "type": "credit", "reference": "REF123"}`
    };

    return examples[bankType] || examples.attijari;
  }

  private static analyzeTextFormat(text: string): string {
    const lines = text.split('\n').slice(0, 10);
    return lines.map((line, i) => `Line ${i + 1}: "${line.substring(0, 50)}${line.length > 50 ? '...' : ''}"`).join('\n');
  }

  private static detectLanguages(text: string): string {
    const langs = [];
    if (/[\u0600-\u06FF]/.test(text)) langs.push('Arabic');
    if (/[éèêëàâäôöûüçÉÈÊËÀÂÄÔÖÛÜÇ]/.test(text)) langs.push('French');
    if (/[a-zA-Z]/.test(text) && !langs.includes('French')) langs.push('English');
    return langs.join(' + ') || 'Unknown';
  }

  private static detectDateFormat(text: string): string {
    if (/\d{2}\/\d{2}\/\d{4}/.test(text)) return 'DD/MM/YYYY';
    if (/\d{2}-\d{2}-\d{4}/.test(text)) return 'DD-MM-YYYY';
    if (/\d{4}-\d{2}-\d{2}/.test(text)) return 'YYYY-MM-DD';
    return 'Mixed or unknown';
  }

  private static detectAmountFormat(text: string): string {
    if (/\d+\.\d{3}/.test(text)) return '1.000 (point thousands, no decimal)';
    if (/\d+,\d{2}/.test(text)) return '1,000.00 (comma thousands, point decimal)';
    if (/\d+\.\d{2}/.test(text)) return '1.000,00 (point thousands, comma decimal)';
    return 'Standard';
  }

  private static detectCurrency(text: string): string {
    if (/د\.ت/.test(text)) return 'د.ت (Arabic)';
    if (/DT/.test(text)) return 'DT';
    if (/TND/.test(text)) return 'TND';
    return 'Implied TND';
  }

  private static analyzeTransaction(tx: any): string {
    return `BANK TRANSACTION TO MATCH:
• Date: ${tx.date}
• Description: ${tx.description}
• Amount: ${tx.amount} TND
• Type: ${tx.type}
• Reference: ${tx.reference || 'None'}
• Detected Keywords: ${this.extractKeywords(tx.description)}

SEMANTIC ANALYSIS:
- Likely category: ${this.categorizeTransaction(tx)}
- Common Tunisian accounting counterpart: ${this.suggestAccountingCategory(tx)}`;
  }

  private static formatCandidates(entries: any[]): string {
    return `CANDIDATE ACCOUNTING ENTRIES (${entries.length}):
${entries.map((entry, i) => `
[${i}] ${entry.date} | ${entry.description} | ${entry.amount} TND | ${entry.accountCode || 'No account'} | Type: ${entry.type || 'unknown'}`).join('\n')}`;
  }

  private static buildRAGContext(ragContext: any): string {
    if (!ragContext?.patterns?.length) return '';

    return `HISTORICAL MATCHING PATTERNS (from ${ragContext.patterns.length} previous reconciliations):
${ragContext.patterns.slice(0, 5).map((p: any) => 
  `• "${p.bankPattern}" → "${p.accountingPattern}" (${p.confidence * 100}% confidence, used ${p.count} times)`
).join('\n')}`;
  }

  private static getMatchingRulesForType(type: string): string {
    const rules = {
      fee: `FEE MATCHING RULES:
• Bank commissions often match "627000 - Commissions bancaires"
• May include VAT (19%) → match "44566 - TVA déductible"
• Check for commission splitting across multiple entries`,
      
      debit: `DEBIT MATCHING RULES:
• Cheque payments match suppliers (401XXX)
• Transfers match various accounts based on description
• Look for exact amount matches first`,
      
      credit: `CREDIT MATCHING RULES:
• Check deposits match clients (411XXX)
• Transfers match various income accounts
• May be grouped across multiple accounting entries`
    };

    return rules[type as keyof typeof rules] || 'Standard matching rules apply.';
  }

  private static extractKeywords(description: string): string {
    const keywords = [];
    if (/cheque|chèque|chq|شيك/i.test(description)) keywords.push('cheque');
    if (/virement|vir|حوالة/i.test(description)) keywords.push('transfer');
    if (/commission|com|عمولة/i.test(description)) keywords.push('commission');
    if (/tva/i.test(description)) keywords.push('vat');
    if (/carte|visa|mastercard/i.test(description)) keywords.push('card');
    if (/cnss/i.test(description)) keywords.push('social_security');
    return keywords.join(', ') || 'none';
  }

  private static categorizeTransaction(tx: any): string {
    const desc = tx.description.toLowerCase();
    if (/cheque|chèque|chq|شيك/i.test(desc)) {
      return tx.amount < 0 ? 'cheque_payment' : 'cheque_deposit';
    }
    if (/commission|com|عمولة|frais|agios/i.test(desc)) return 'bank_fee';
    if (/virement|vir|حوالة/i.test(desc)) return 'transfer';
    if (/carte|visa|mastercard/i.test(desc)) return 'card_transaction';
    if (/cnss/i.test(desc)) return 'social_security';
    return 'general';
  }

  private static suggestAccountingCategory(tx: any): string {
    const type = this.categorizeTransaction(tx);
    const suggestions = {
      cheque_payment: 'Supplier account (401XXX) or "CHQ" entry',
      cheque_deposit: 'Client account (411XXX) or "REMISE CHQ"',
      bank_fee: '627000 - Commissions bancaires',
      transfer: '512000 - Virements or specific transfer account',
      card_transaction: '627500 - Frais de carte bancaire',
      social_security: '431000 - Organismes sociaux'
    };
    return suggestions[type] || 'General expense/income account';
  }

  private static getValidationRules(bankType: BankType): string {
    const rules = {
      attijari: `1. Dates in DD/MM/YYYY format
2. Amounts with . as decimal: 2.380
3. Balance column progression
4. Commission entries have VAT (19%)`,
      
      atb: `1. Mixed Arabic/French text
2. Amounts may use Arabic numerals
3. Currency: د.ت or DT
4. Check for right-to-left text issues`,
      
      biat: `1. Table format with columns
2. French descriptions
3. Separate debit/credit columns
4. Balance calculation`,
      
      bna: `1. Often has operation codes
2. May have value dates
3. Various commission types
4. Agricultural sector specific terms`
    };

    return rules[bankType] || 'Standard validation rules';
  }
}