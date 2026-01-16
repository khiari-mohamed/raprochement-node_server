import { Injectable } from '@nestjs/common';

interface PCNAccount {
  name: string;
  type: string;
}

@Injectable()
export class PCNService {
  private readonly pcnAccounts: Record<string, PCNAccount> = {
    // Class 1: Capital Accounts
    '101000': { name: 'Capital social', type: 'capital' },
    '106000': { name: 'Réserves', type: 'capital' },
    '110000': { name: 'Report à nouveau', type: 'capital' },
    '120000': { name: 'Résultat de l\'exercice', type: 'capital' },
    '130000': { name: 'Subventions d\'investissement', type: 'capital' },
    '150000': { name: 'Emprunts et dettes assimilées', type: 'capital' },
    
    // Class 2: Fixed Assets
    '201000': { name: 'Frais d\'établissement', type: 'immobilisation' },
    '210000': { name: 'Immobilisations incorporelles', type: 'immobilisation' },
    '220000': { name: 'Terrains', type: 'immobilisation' },
    '230000': { name: 'Constructions', type: 'immobilisation' },
    '240000': { name: 'Matériel et outillage', type: 'immobilisation' },
    '250000': { name: 'Mobilier et matériel de bureau', type: 'immobilisation' },
    '260000': { name: 'Matériel de transport', type: 'immobilisation' },
    '270000': { name: 'Immobilisations financières', type: 'immobilisation' },
    '280000': { name: 'Amortissements', type: 'immobilisation' },
    
    // Class 3: Inventory
    '310000': { name: 'Matières premières', type: 'stock' },
    '320000': { name: 'Autres approvisionnements', type: 'stock' },
    '350000': { name: 'Produits finis', type: 'stock' },
    '370000': { name: 'Stocks de marchandises', type: 'stock' },
    
    // Class 4: Third Parties (Most used in reconciliation)
    '401000': { name: 'Fournisseurs', type: 'tiers' },
    '402000': { name: 'Fournisseurs - Effets à payer', type: 'tiers' },
    '408000': { name: 'Fournisseurs - Factures non parvenues', type: 'tiers' },
    '409000': { name: 'Fournisseurs débiteurs', type: 'tiers' },
    '411000': { name: 'Clients', type: 'tiers' },
    '412000': { name: 'Clients - Effets à recevoir', type: 'tiers' },
    '416000': { name: 'Clients douteux', type: 'tiers' },
    '418000': { name: 'Clients - Produits à recevoir', type: 'tiers' },
    '421000': { name: 'Personnel - Rémunérations dues', type: 'tiers' },
    '425000': { name: 'Personnel - Avances et acomptes', type: 'tiers' },
    '431000': { name: 'Sécurité sociale', type: 'tiers' },
    '441000': { name: 'État - Impôts sur les bénéfices', type: 'tiers' },
    '442000': { name: 'État - Autres impôts et taxes', type: 'tiers' },
    '443000': { name: 'État - TVA facturée', type: 'tiers' },
    '445000': { name: 'État - TVA récupérable', type: 'tiers' },
    '455000': { name: 'Associés - Comptes courants', type: 'tiers' },
    '457000': { name: 'Associés - Dividendes à payer', type: 'tiers' },
    '461000': { name: 'Créditeurs divers', type: 'tiers' },
    '462000': { name: 'Débiteurs divers', type: 'tiers' },
    '471000': { name: 'Comptes transitoires ou d\'attente', type: 'tiers' },
    '475000': { name: 'Comptes de régularisation - Actif', type: 'tiers' },
    '476000': { name: 'Comptes de régularisation - Passif', type: 'tiers' },
    
    // Class 5: Financial Accounts (Critical for bank reconciliation)
    '511100': { name: 'Caisse - Espèces', type: 'tresorerie' },
    '511200': { name: 'Caisse - Chèques à encaisser', type: 'tresorerie' },
    '511300': { name: 'Caisse - Effets à encaisser', type: 'tresorerie' },
    '512000': { name: 'Banques', type: 'tresorerie' },
    '513000': { name: 'Comptes chèques postaux', type: 'tresorerie' },
    '514000': { name: 'Trésor', type: 'tresorerie' },
    '516000': { name: 'Virements internes', type: 'tresorerie' },
    '530000': { name: 'Cautions et dépôts versés', type: 'tresorerie' },
    '540000': { name: 'Valeurs mobilières de placement', type: 'tresorerie' },
    '580000': { name: 'Virements internes', type: 'tresorerie' },
    
    // Class 6: Expenses (Used in regularization entries)
    '601000': { name: 'Achats de matières premières', type: 'charge' },
    '602000': { name: 'Achats d\'autres approvisionnements', type: 'charge' },
    '604000': { name: 'Achats de marchandises', type: 'charge' },
    '606000': { name: 'Achats non stockés', type: 'charge' },
    '607000': { name: 'Achats de services', type: 'charge' },
    '609000': { name: 'Rabais, remises et ristournes obtenus', type: 'charge' },
    '611000': { name: 'Sous-traitance générale', type: 'charge' },
    '613000': { name: 'Locations', type: 'charge' },
    '615000': { name: 'Entretien et réparations', type: 'charge' },
    '616000': { name: 'Primes d\'assurances', type: 'charge' },
    '622000': { name: 'Rémunérations du personnel', type: 'charge' },
    '623000': { name: 'Charges sociales', type: 'charge' },
    '625000': { name: 'Frais de déplacement', type: 'charge' },
    '626000': { name: 'Frais postaux et de télécommunications', type: 'charge' },
    '627000': { name: 'Services bancaires', type: 'charge' },
    '627100': { name: 'Commissions bancaires', type: 'charge' },
    '627200': { name: 'Intérêts bancaires', type: 'charge' },
    '628000': { name: 'Divers', type: 'charge' },
    '631000': { name: 'Impôts et taxes directs', type: 'charge' },
    '632000': { name: 'Impôts et taxes indirects', type: 'charge' },
    '651000': { name: 'Redevances pour concessions, brevets', type: 'charge' },
    '661000': { name: 'Charges d\'intérêts', type: 'charge' },
    '671000': { name: 'Charges exceptionnelles', type: 'charge' },
    '681000': { name: 'Dotations aux amortissements', type: 'charge' },
    '691000': { name: 'Impôts sur les bénéfices', type: 'charge' },
    
    // Class 7: Revenue (Used in regularization entries)
    '701000': { name: 'Ventes de produits finis', type: 'produit' },
    '704000': { name: 'Ventes de marchandises', type: 'produit' },
    '707000': { name: 'Ventes de prestations de services', type: 'produit' },
    '708000': { name: 'Produits des activités annexes', type: 'produit' },
    '709000': { name: 'Rabais, remises et ristournes accordés', type: 'produit' },
    '741000': { name: 'Subventions d\'exploitation', type: 'produit' },
    '751000': { name: 'Autres produits d\'exploitation', type: 'produit' },
    '761000': { name: 'Produits financiers', type: 'produit' },
    '768000': { name: 'Intérêts et produits assimilés', type: 'produit' },
    '771000': { name: 'Produits exceptionnels', type: 'produit' },
    '781000': { name: 'Reprises sur amortissements', type: 'produit' },
  };

  private readonly categoryToAccount: Record<string, string> = {
    'FRAIS_BANCAIRE': '627100',
    'COMMISSION_BANCAIRE': '627100',
    'INTERET_DEBITEUR': '627200',
    'INTERET_CREDITEUR': '768000',
    'VIREMENT_RECU': '471000',
    'VIREMENT_EMIS': '401000',
    'CHEQUE': '511200',
    'AUTRE': '471000',
  };

  validateAccount(accountCode: string): {
    valid: boolean;
    accountCode?: string;
    name?: string;
    type?: string;
    confidence?: number;
    message?: string;
  } {
    const code = accountCode.trim();
    
    if (this.pcnAccounts[code]) {
      return {
        valid: true,
        accountCode: code,
        name: this.pcnAccounts[code].name,
        type: this.pcnAccounts[code].type,
        confidence: 1.0,
      };
    }
    
    // Try partial match
    for (const [pcnCode, details] of Object.entries(this.pcnAccounts)) {
      if (pcnCode.startsWith(code.substring(0, 3))) {
        return {
          valid: false,
          accountCode: pcnCode,
          name: details.name,
          confidence: 0.7,
          message: `Account ${code} not found. Did you mean ${pcnCode}?`,
        };
      }
    }
    
    return {
      valid: false,
      confidence: 0.0,
      message: `Account ${code} not found in PCN`,
    };
  }

  getAccountForCategory(category: string): {
    accountCode: string;
    name: string;
    type: string;
    confidence: number;
  } {
    const accountCode = this.categoryToAccount[category] || '471000';
    
    if (this.pcnAccounts[accountCode]) {
      return {
        accountCode,
        name: this.pcnAccounts[accountCode].name,
        type: this.pcnAccounts[accountCode].type,
        confidence: 0.9,
      };
    }
    
    return {
      accountCode: '471000',
      name: 'Comptes transitoires ou d\'attente',
      type: 'tiers',
      confidence: 0.5,
    };
  }

  suggestAccountForDescription(description: string, amount: number): {
    accountCode: string;
    name: string;
    type: string;
    confidence: number;
  } {
    const descLower = description.toLowerCase();
    
    // Bank fees patterns
    if (descLower.includes('frais') || descLower.includes('commission') || descLower.includes('agios')) {
      return this.getAccountForCategory('FRAIS_BANCAIRE');
    }
    
    // Interest patterns
    if (descLower.includes('interet') || descLower.includes('intérêt')) {
      return amount > 0 
        ? this.getAccountForCategory('INTERET_CREDITEUR')
        : this.getAccountForCategory('INTERET_DEBITEUR');
    }
    
    // Transfer patterns
    if (descLower.includes('virement') || descLower.includes('transfer')) {
      return amount > 0
        ? this.getAccountForCategory('VIREMENT_RECU')
        : this.getAccountForCategory('VIREMENT_EMIS');
    }
    
    // Check patterns
    if (descLower.includes('cheque') || descLower.includes('chèque')) {
      return this.getAccountForCategory('CHEQUE');
    }
    
    // Default to suspense account
    return this.getAccountForCategory('AUTRE');
  }

  getAllAccounts(): Record<string, PCNAccount> {
    return this.pcnAccounts;
  }

  getAccountsByType(accountType: string): Record<string, PCNAccount> {
    return Object.fromEntries(
      Object.entries(this.pcnAccounts).filter(([_, details]) => details.type === accountType)
    );
  }
}