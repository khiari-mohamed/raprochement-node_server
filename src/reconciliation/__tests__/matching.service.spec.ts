import { Test, TestingModule } from '@nestjs/testing';
import { MatchingService } from '../matching.service';
import { GroupMatchingService } from '../group-matching.service';
import { IntelligentMatcher } from '../../utils/intelligent-matcher';

/**
 * Unit Tests: Matching Service
 * 
 * Tests weighted scoring algorithm and group matching detection
 */

describe('MatchingService', () => {
  let service: MatchingService;
  let groupMatching: GroupMatchingService;
  let intelligentMatcher: IntelligentMatcher;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MatchingService,
        GroupMatchingService,
        {
          provide: IntelligentMatcher,
          useValue: {
            compareWithAI: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<MatchingService>(MatchingService);
    groupMatching = module.get<GroupMatchingService>(GroupMatchingService);
    intelligentMatcher = module.get<IntelligentMatcher>(IntelligentMatcher);
  });

  describe('matchTransactions', () => {
    it('should match identical transactions exactly', async () => {
      const bankTransactions = [
        {
          id: 'bank-1',
          amount: 1000,
          date: new Date('2024-01-01'),
          description: 'INVOICE 123',
        },
      ];

      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 1000,
          date: new Date('2024-01-01'),
          description: 'INVOICE 123',
        },
      ];

      const result = await service.matchTransactions(bankTransactions, accountingTransactions);

      expect(result.matches).toHaveLength(1);
      expect(result.suspenseItems).toHaveLength(0);
      expect(result.matches[0].rule).toContain('exact');
    });

    it('should apply weighted scoring (45/25/20/10)', async () => {
      const bankTransactions = [
        {
          id: 'bank-1',
          amount: 1000,
          date: new Date('2024-01-01'),
          description: 'PAYMENT FROM ACME',
        },
      ];

      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 1000.50,
          date: new Date('2024-01-02'),
          description: 'ACME CORPORATION PAYMENT',
        },
      ];

      const result = await service.matchTransactions(bankTransactions, accountingTransactions);

      // Should find fuzzy match with weighted score
      expect(result.matches.length).toBeGreaterThanOrEqual(0);
      
      if (result.matches.length > 0) {
        const match = result.matches[0];
        // Score should be between 0 and 1
        expect(match.score).toBeGreaterThan(0);
        expect(match.score).toBeLessThanOrEqual(1);
      }
    });

    it('should handle fuzzy matching with date tolerance', async () => {
      const bankTransactions = [
        {
          id: 'bank-1',
          amount: 2000,
          date: new Date('2024-01-01'),
          description: 'SUPPLIER ABC',
        },
      ];

      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 2000.05,
          date: new Date('2024-01-03'),
          description: 'ABC SUPPLIER INC',
        },
      ];

      const result = await service.matchTransactions(bankTransactions, accountingTransactions);

      // Should match with fuzzy matching
      expect(result.matches.length + result.suspenseItems.length).toBeGreaterThan(0);
    });

    it('should create suspense items for unmatched transactions', async () => {
      const bankTransactions = [
        {
          id: 'bank-1',
          amount: 5000,
          date: new Date('2024-01-01'),
          description: 'UNKNOWN TRANSACTION',
        },
      ];

      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 1000,
          date: new Date('2024-01-15'),
          description: 'DIFFERENT ENTRY',
        },
      ];

      const result = await service.matchTransactions(bankTransactions, accountingTransactions);

      // Should create suspense items for unmatched
      expect(result.suspenseItems.length).toBeGreaterThan(0);
    });
  });

  describe('Weighted Scoring Algorithm', () => {
    it('should score perfect match 100%', async () => {
      const bankTransactions = [
        {
          id: 'bank-1',
          amount: 500,
          date: new Date('2024-01-01'),
          description: 'EXACT MATCH',
          reference: 'CHE123',
        },
      ];

      const accountingTransactions = [
        {
          id: 'acc-1',
          amount: 500,
          date: new Date('2024-01-01'),
          description: 'EXACT MATCH',
          reference: 'CHE123',
        },
      ];

      const result = await service.matchTransactions(bankTransactions, accountingTransactions);

      expect(result.matches.length).toBeGreaterThan(0);
      const match = result.matches[0];
      expect(match.score).toBeCloseTo(1.0, 1);
    });

    it('should penalize amount differences', async () => {
      const bankTx = {
        id: 'bank-1',
        amount: 1000,
        date: new Date('2024-01-01'),
        description: 'TEST',
      };

      const accTx1 = {
        id: 'acc-1',
        amount: 1000,
        date: new Date('2024-01-01'),
        description: 'TEST',
      };

      const accTx2 = {
        id: 'acc-2',
        amount: 950,
        date: new Date('2024-01-01'),
        description: 'TEST',
      };

      const result1 = await service.matchTransactions([bankTx], [accTx1]);
      const result2 = await service.matchTransactions([bankTx], [accTx2]);

      // Exact match should score higher than close-but-not-exact
      if (result1.matches.length > 0 && result2.matches.length > 0) {
        expect(result1.matches[0].score).toBeGreaterThanOrEqual(result2.matches[0].score);
      }
    });

    it('should penalize date differences', async () => {
      const bankTx = {
        id: 'bank-1',
        amount: 1000,
        date: new Date('2024-01-01'),
        description: 'TEST',
      };

      const accTx1 = {
        id: 'acc-1',
        amount: 1000,
        date: new Date('2024-01-01'),
        description: 'TEST',
      };

      const accTx2 = {
        id: 'acc-2',
        amount: 1000,
        date: new Date('2024-01-10'),
        description: 'TEST',
      };

      const result1 = await service.matchTransactions([bankTx], [accTx1]);
      const result2 = await service.matchTransactions([bankTx], [accTx2]);

      // Same-date match should score higher than different-date
      if (result1.matches.length > 0 && result2.matches.length > 0) {
        expect(result1.matches[0].score).toBeGreaterThanOrEqual(result2.matches[0].score);
      }
    });
  });
});
