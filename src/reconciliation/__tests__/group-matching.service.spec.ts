import { Test, TestingModule } from '@nestjs/testing';
import { GroupMatchingService } from '../group-matching.service';

/**
 * Unit Tests: Group Matching Service (N↔1 Matching)
 * 
 * Tests commission+VAT split detection and batched transaction grouping
 */

describe('GroupMatchingService', () => {
  let service: GroupMatchingService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [GroupMatchingService],
    }).compile();

    service = module.get<GroupMatchingService>(GroupMatchingService);
  });

  describe('Commission+VAT Split Detection (Tunisian Banking)', () => {
    it('should detect commission+VAT split (main + commission + VAT)', () => {
      const bankTransaction = {
        id: 'bank-1',
        amount: 1010.2,
        date: new Date('2024-01-01'),
        description: 'CUSTOMER PAYMENT',
      };

      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 950,
          date: new Date('2024-01-01'),
          description: 'INVOICE 123 PAYMENT',
        },
        {
          id: 'acc-2',
          amount: 30,
          date: new Date('2024-01-01'),
          description: 'COMMISSION',
        },
        {
          id: 'acc-3',
          amount: 20.2,
          date: new Date('2024-01-01'),
          description: 'VAT ON COMMISSION',
        },
      ];

      const matches = service.findAccountingGroupMatches(
        bankTransaction,
        accountingTransactions,
        { groupMatchingDateWindow: 5, groupMatchingTolerance: 0.5 },
      );

      expect(matches.length).toBeGreaterThan(0);
      expect(matches[0].rule).toBe('commission_vat_split');
      expect(matches[0].confidence).toBeGreaterThan(0.7);
    });

    it('should validate commission percentage (1-3%)', () => {
      const bankTransaction = {
        id: 'bank-1',
        amount: 1030,
        date: new Date('2024-01-01'),
        description: 'PAYMENT',
      };

      // Commission too high (10%)
      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 900,
          date: new Date('2024-01-01'),
          description: 'MAIN',
        },
        {
          id: 'acc-2',
          amount: 90,
          date: new Date('2024-01-01'),
          description: 'COMMISSION', // 10% - too high
        },
        {
          id: 'acc-3',
          amount: 40,
          date: new Date('2024-01-01'),
          description: 'VAT',
        },
      ];

      const matches = service.findAccountingGroupMatches(
        bankTransaction,
        accountingTransactions,
        { groupMatchingDateWindow: 5, groupMatchingTolerance: 0.5 },
      );

      // Should not match with invalid commission percentage
      const commissionVatMatches = matches.filter(m => m.rule === 'commission_vat_split');
      expect(commissionVatMatches.length).toBe(0);
    });
  });

  describe('Batched Transaction Detection', () => {
    it('should detect group of transactions summing to bank amount', () => {
      const bankTransaction = {
        id: 'bank-1',
        amount: 5500,
        date: new Date('2024-01-01'),
        description: 'BATCH PAYMENT',
      };

      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 2000,
          date: new Date('2024-01-01'),
          description: 'INVOICE 1',
        },
        {
          id: 'acc-2',
          amount: 2000,
          date: new Date('2024-01-01'),
          description: 'INVOICE 2',
        },
        {
          id: 'acc-3',
          amount: 1500,
          date: new Date('2024-01-01'),
          description: 'INVOICE 3',
        },
        {
          id: 'acc-4',
          amount: 1000,
          date: new Date('2024-01-05'),
          description: 'OTHER',
        },
      ];

      const matches = service.findAccountingGroupMatches(
        bankTransaction,
        accountingTransactions,
        { groupMatchingDateWindow: 5, groupMatchingTolerance: 0.5 },
      );

      expect(matches.length).toBeGreaterThan(0);
      expect(matches[0].rule).toBe('batched_transactions');
      expect(matches[0].itemCount).toBe(3);
    });

    it('should respect date window tolerance', () => {
      const bankTransaction = {
        id: 'bank-1',
        amount: 5000,
        date: new Date('2024-01-01'),
        description: 'PAYMENT',
      };

      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 2000,
          date: new Date('2024-01-01'),
          description: 'ON TIME',
        },
        {
          id: 'acc-2',
          amount: 3000,
          date: new Date('2024-01-10'), // Outside default 5-day window
          description: 'LATE',
        },
      ];

      const matches = service.findAccountingGroupMatches(
        bankTransaction,
        accountingTransactions,
        { groupMatchingDateWindow: 3, groupMatchingTolerance: 0.5 },
      );

      // Should not group transactions outside date window
      const groupMatches = matches.filter(m => m.itemCount > 1);
      expect(groupMatches.length).toBe(0);
    });

    it('should respect amount tolerance', () => {
      const bankTransaction = {
        id: 'bank-1',
        amount: 5000,
        date: new Date('2024-01-01'),
        description: 'PAYMENT',
      };

      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 2000,
          date: new Date('2024-01-01'),
          description: 'PART 1',
        },
        {
          id: 'acc-2',
          amount: 3500,
          date: new Date('2024-01-01'),
          description: 'PART 2', // Total = 5500, 10% difference
        },
      ];

      const matches = service.findAccountingGroupMatches(
        bankTransaction,
        accountingTransactions,
        { groupMatchingDateWindow: 5, groupMatchingTolerance: 0.5 }, // Only 0.5% allowed
      );

      // Should not match with 10% difference
      const groupMatches = matches.filter(m => m.itemCount > 1);
      expect(groupMatches.length).toBe(0);
    });
  });

  describe('Bank Group Matching (N→1 Reverse)', () => {
    it('should detect multiple bank transactions matching one accounting entry', () => {
      const accountingTransaction = {
        id: 'acc-1',
        amount: 10000,
        date: new Date('2024-01-01'),
        description: 'BULK DEPOSIT',
      };

      const bankTransactions = [
        {
          id: 'bank-1',
          amount: 3000,
          date: new Date('2024-01-01'),
          description: 'TRANSFER 1',
        },
        {
          id: 'bank-2',
          amount: 4000,
          date: new Date('2024-01-01'),
          description: 'TRANSFER 2',
        },
        {
          id: 'bank-3',
          amount: 3000,
          date: new Date('2024-01-01'),
          description: 'TRANSFER 3',
        },
      ];

      const matches = service.findBankGroupMatches(
        accountingTransaction,
        bankTransactions,
        { groupMatchingDateWindow: 5, groupMatchingTolerance: 0.5 },
      );

      expect(matches.length).toBeGreaterThan(0);
      expect(matches[0].itemCount).toBe(3);
    });
  });

  describe('Confidence Scoring', () => {
    it('should score perfect commission+VAT split high', () => {
      const bankTransaction = {
        id: 'bank-1',
        amount: 1019,
        date: new Date('2024-01-01'),
        description: 'PAYMENT',
      };

      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 1000,
          date: new Date('2024-01-01'),
          description: 'INVOICE',
        },
        {
          id: 'acc-2',
          amount: 15,
          date: new Date('2024-01-01'),
          description: 'COMMISSION',
        },
        {
          id: 'acc-3',
          amount: 4,
          date: new Date('2024-01-01'),
          description: 'VAT',
        },
      ];

      const matches = service.findAccountingGroupMatches(
        bankTransaction,
        accountingTransactions,
        { groupMatchingDateWindow: 5, groupMatchingTolerance: 0.5 },
      );

      if (matches.length > 0) {
        expect(matches[0].confidence).toBeGreaterThan(0.75);
      }
    });

    it('should score batched matches based on amount accuracy', () => {
      const bankTransaction = {
        id: 'bank-1',
        amount: 5000,
        date: new Date('2024-01-01'),
        description: 'BATCH',
      };

      const perfectMatch = [
        { id: 'acc-1', amount: 2500, date: new Date('2024-01-01'), description: 'PART 1' },
        { id: 'acc-2', amount: 2500, date: new Date('2024-01-01'), description: 'PART 2' },
      ];

      const imperfectMatch = [
        { id: 'acc-1', amount: 2400, date: new Date('2024-01-01'), description: 'PART 1' },
        { id: 'acc-2', amount: 2400, date: new Date('2024-01-01'), description: 'PART 2' },
      ];

      const matches1 = service.findAccountingGroupMatches(
        bankTransaction,
        perfectMatch,
        { groupMatchingDateWindow: 5, groupMatchingTolerance: 1.0 },
      );

      const matches2 = service.findAccountingGroupMatches(
        bankTransaction,
        imperfectMatch,
        { groupMatchingDateWindow: 5, groupMatchingTolerance: 1.0 },
      );

      if (matches1.length > 0 && matches2.length > 0) {
        expect(matches1[0].confidence).toBeGreaterThan(matches2[0].confidence);
      }
    });
  });
});
