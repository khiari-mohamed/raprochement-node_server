export class TunisianBankConfig {
  static readonly DATE_FORMATS = [
    '%d/%m/%Y',
    '%d-%m-%Y',
    '%d%m%Y',
    '%d %m %Y',
  ];

  static readonly BALANCE_KEYWORDS = [
    'SOLDE',
    'SOLDE AU',
    'SOLDE DU',
    'BALANCE',
    'FINAL BALANCE'
  ];

  static readonly TRANSACTION_TYPES = {
    'CHEQUE': ['REGLEMENT CHEQUE', 'CHEQUE', 'CHQ', 'CH'],
    'VIREMENT': ['VIREMENT', 'TRANSFERT', 'VIR', 'VIRM', 'VERSEMENT'],
    'PRELEVEMENT': ['PRELEVEMENT', 'PRLV', 'RETRAIT'],
    'CARTE': ['CARTE BANCAIRE', 'CB', 'CLC', 'TPAY', 'PAY', 'POS'],
    'TPE': ['TPE', 'REGLEMENT TPE', 'RÉG TPE'],
    'COMMISSION': ['ENG/SIGNATURE', 'COMMISSION', 'FRAIS', 'FRAIS DIVERS'],
    'EFFET': ['EFFET', 'BILLET', 'LETTRE'],
    'CREDIT': ['CREDIT', 'PRÊT', 'LOAN'],
    'DEBIT': ['DEBIT', 'RETRAIT']
  };

  static normalizeTransactionType(description: string): string {
    if (!description) return 'OTHER';
    
    const descUpper = description.toUpperCase();
    
    for (const [txType, keywords] of Object.entries(this.TRANSACTION_TYPES)) {
      for (const keyword of keywords) {
        if (descUpper.includes(keyword)) {
          return txType;
        }
      }
    }
    
    return 'OTHER';
  }

  static normalizeAmount(amount: any): number {
    if (typeof amount === 'number') return amount;
    
    const amountStr = String(amount || '0');
    
    // Tunisian format: spaces for thousands, comma for decimal
    let normalized = amountStr
      .replace(/\s/g, '')  // Remove spaces (thousands separator)
      .replace(',', '.')   // Replace comma with dot for decimal
      .replace(/[^\d.-]/g, ''); // Remove non-numeric characters except dot and minus
    
    const result = parseFloat(normalized) || 0;
    
    return result;
  }

  static normalizeDescription(description: string): string {
    if (!description) return '';
    
    // Remove extra spaces and normalize case
    return description
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  }

  static parseTunisianDate(dateStr: string): Date | null {
    if (!dateStr) return null;
    
    const formats = [
      // DDMMYYYY
      { regex: /^(\d{2})(\d{2})(\d{4})$/, parse: (m: RegExpMatchArray) => 
        new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1])) },
      
      // DD/MM/YYYY
      { regex: /^(\d{2})\/(\d{2})\/(\d{4})$/, parse: (m: RegExpMatchArray) => 
        new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1])) },
      
      // DD-MM-YYYY
      { regex: /^(\d{2})-(\d{2})-(\d{4})$/, parse: (m: RegExpMatchArray) => 
        new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1])) },
      
      // DDMMYY
      { regex: /^(\d{2})(\d{2})(\d{2})$/, parse: (m: RegExpMatchArray) => {
        const year = parseInt(m[3]) + 2000;
        return new Date(year, parseInt(m[2]) - 1, parseInt(m[1]));
      }},
    ];
    
    for (const format of formats) {
      const match = dateStr.match(format.regex);
      if (match) {
        try {
          return format.parse(match);
        } catch {
          continue;
        }
      }
    }
    
    return null;
  }

  static isBalanceLine(description: string): boolean {
    if (!description) return false;
    
    const descUpper = description.toUpperCase();
    return this.BALANCE_KEYWORDS.some(keyword => descUpper.includes(keyword));
  }
}