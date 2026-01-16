import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PCNService } from './pcn.service';

export interface RegularizationEntry {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  description: string;
}

export interface RegularizationJournal {
  entryNumber: string;
  date: string;
  description: string;
  lines: RegularizationEntry[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
}

@Injectable()
export class RegularizationService {
  private readonly logger = new Logger(RegularizationService.name);
  private entryCounter = 1;

  constructor(
    private prisma: PrismaService,
    private pcnService: PCNService,
  ) {}

  async generateEntriesForReconciliation(
    reconciliationId: string,
    userId: string,
  ): Promise<RegularizationJournal[]> {
    try {
      // Load reconciliation with suspense items
      const reconciliation = await this.prisma.reconciliation.findUnique({
        where: { id: reconciliationId },
        include: {
          suspenseItems: true,
        },
      });

      if (!reconciliation) {
        throw new Error('Reconciliation not found');
      }

      // Load suspense transactions
      const suspenseItems = await Promise.all(
        reconciliation.suspenseItems.map(async (item) => {
          let transaction;
          if (item.transactionType === 'bank') {
            transaction = await this.prisma.bankTransaction.findUnique({
              where: { id: item.transactionId },
            });
          } else {
            transaction = await this.prisma.accountingTransaction.findUnique({
              where: { id: item.transactionId },
            });
          }
          
          return {
            ...item,
            transaction,
          };
        }),
      );

      // Generate entries
      const entries: RegularizationJournal[] = [];
      const reconciliationDate = reconciliation.createdAt.toISOString().split('T')[0];

      for (const item of suspenseItems) {
        if (item.transactionType === 'bank') {
          const entry = await this.generateBankSuspenseEntry(item, reconciliationDate);
          if (entry) entries.push(entry);
        } else {
          const entry = await this.generateAccountingSuspenseEntry(item, reconciliationDate);
          if (entry) entries.push(entry);
        }
      }

      // Validate entries
      const validation = this.validateEntries(entries);
      if (!validation.valid) {
        this.logger.warn(`Regularization entries validation failed: ${validation.errors.join(', ')}`);
      }

      // Log generation
      await this.logAudit('regularization_generated', reconciliationId, userId, {
        entryCount: entries.length,
        validation,
      });

      return entries;

    } catch (error) {
      this.logger.error(`Regularization generation failed: ${error.message}`, error.stack);
      throw error;
    }
  }

  private async generateBankSuspenseEntry(item: any, date: string): Promise<RegularizationJournal> {
    const transaction = item.transaction;
    const amount = Math.abs(transaction.amount);
    const description = transaction.description.substring(0, 100);
    const category = item.suggestedCategory || 'AUTRE';

    // Get appropriate PCN account
    const accountInfo = this.pcnService.getAccountForCategory(category);
    const expenseAccount = accountInfo.accountCode;
    const expenseName = accountInfo.name;

    // Bank account (always 512000)
    const bankAccount = '512000';
    const bankName = 'Banques';

    // Create journal entry
    const entryNumber = `REG${this.entryCounter.toString().padStart(6, '0')}`;
    this.entryCounter++;

    const journal: RegularizationJournal = {
      entryNumber,
      date,
      description: `Régularisation: ${description}`,
      lines: [],
      totalDebit: 0,
      totalCredit: 0,
      isBalanced: false,
    };

    // Determine debit/credit based on amount sign
    if (transaction.amount < 0) {
      // Negative amount = expense/payment
      journal.lines.push({
        accountCode: expenseAccount,
        accountName: expenseName,
        debit: amount,
        credit: 0,
        description,
      });
      journal.lines.push({
        accountCode: bankAccount,
        accountName: bankName,
        debit: 0,
        credit: amount,
        description,
      });
    } else {
      // Positive amount = income/receipt
      journal.lines.push({
        accountCode: bankAccount,
        accountName: bankName,
        debit: amount,
        credit: 0,
        description,
      });
      journal.lines.push({
        accountCode: expenseAccount,
        accountName: expenseName,
        debit: 0,
        credit: amount,
        description,
      });
    }

    journal.totalDebit = journal.lines.reduce((sum, line) => sum + line.debit, 0);
    journal.totalCredit = journal.lines.reduce((sum, line) => sum + line.credit, 0);
    journal.isBalanced = Math.abs(journal.totalDebit - journal.totalCredit) < 0.01;

    return journal;
  }

  private async generateAccountingSuspenseEntry(item: any, date: string): Promise<RegularizationJournal> {
    const transaction = item.transaction;
    const amount = Math.abs(transaction.amount);
    const description = transaction.description.substring(0, 100);

    // Create journal entry
    const entryNumber = `REG${this.entryCounter.toString().padStart(6, '0')}`;
    this.entryCounter++;

    const journal: RegularizationJournal = {
      entryNumber,
      date,
      description: `Régularisation: ${description}`,
      lines: [],
      totalDebit: 0,
      totalCredit: 0,
      isBalanced: false,
    };

    // Determine suspense account type
    let suspenseAccount: string;
    let suspenseName: string;

    if (description.toLowerCase().includes('cheque') || description.toLowerCase().includes('chèque')) {
      suspenseAccount = '511200';
      suspenseName = 'Caisse - Chèques à encaisser';
    } else {
      suspenseAccount = '471000';
      suspenseName = 'Comptes transitoires ou d\'attente';
    }

    const bankAccount = '512000';
    const bankName = 'Banques';

    if (transaction.amount < 0) {
      // Payment not yet processed
      journal.lines.push({
        accountCode: suspenseAccount,
        accountName: suspenseName,
        debit: amount,
        credit: 0,
        description,
      });
      journal.lines.push({
        accountCode: bankAccount,
        accountName: bankName,
        debit: 0,
        credit: amount,
        description,
      });
    } else {
      // Receipt not yet processed
      journal.lines.push({
        accountCode: bankAccount,
        accountName: bankName,
        debit: amount,
        credit: 0,
        description,
      });
      journal.lines.push({
        accountCode: suspenseAccount,
        accountName: suspenseName,
        debit: 0,
        credit: amount,
        description,
      });
    }

    journal.totalDebit = journal.lines.reduce((sum, line) => sum + line.debit, 0);
    journal.totalCredit = journal.lines.reduce((sum, line) => sum + line.credit, 0);
    journal.isBalanced = Math.abs(journal.totalDebit - journal.totalCredit) < 0.01;

    return journal;
  }

  private validateEntries(entries: RegularizationJournal[]): {
    valid: boolean;
    balancedEntries: number;
    unbalancedEntries: number;
    invalidAccounts: Array<{ entry: string; account: string; error: string }>;
    errors: string[];
  } {
    const result = {
      valid: true,
      balancedEntries: 0,
      unbalancedEntries: 0,
      invalidAccounts: [],
      errors: [],
    };

    for (const entry of entries) {
      // Check balance
      if (entry.isBalanced) {
        result.balancedEntries++;
      } else {
        result.unbalancedEntries++;
        result.errors.push(`Entry ${entry.entryNumber} is not balanced`);
        result.valid = false;
      }

      // Check PCN accounts
      for (const line of entry.lines) {
        const accountValidation = this.pcnService.validateAccount(line.accountCode);
        if (!accountValidation.valid) {
          result.invalidAccounts.push({
            entry: entry.entryNumber,
            account: line.accountCode,
            error: accountValidation.message,
          });
          result.valid = false;
        }
      }
    }

    return result;
  }

  async exportToAccountingFormat(entries: RegularizationJournal[]): Promise<any[]> {
    const exportData: any[] = [];

    for (const entry of entries) {
      for (const line of entry.lines) {
        exportData.push({
          journal_code: 'OD', // Opérations Diverses
          entry_number: entry.entryNumber,
          entry_date: entry.date,
          account_code: line.accountCode,
          account_name: line.accountName,
          description: line.description,
          debit: line.debit,
          credit: line.credit,
          currency: 'TND',
          piece_number: entry.entryNumber,
        });
      }
    }

    return exportData;
  }

  private async logAudit(eventType: string, entityId: string, userId: string, metadata: any) {
    await this.prisma.auditLog.create({
      data: {
        eventType,
        entityType: 'reconciliation',
        entityId,
        userId,
        action: 'regularization_generated',
        newValues: metadata,
        success: true,
      },
    });
  }
}