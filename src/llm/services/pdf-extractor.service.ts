import { Injectable, Logger } from '@nestjs/common';
import pdfParse from 'pdf-parse';

interface PDFMetadata {
  pageCount: number;
  textLength: number;
  detectedBank?: string;
  detectedLanguage: 'fr' | 'ar' | 'mixed';
  quality: 'high' | 'medium' | 'low';
}

@Injectable()
export class PdfExtractorService {
  private readonly logger = new Logger(PdfExtractorService.name);

  private readonly bankSignatures = {
    attijari: ['attijari', 'attijari bank', 'wafa'],
    atb: ['arab tunisian bank', 'atb', 'banque arabe'],
    biat: ['biat', 'banque internationale'],
    bna: ['bna', 'banque nationale'],
    stb: ['stb', 'société tunisienne'],
    amen: ['amen bank', 'amen']
  };

  async extractText(pdfBuffer: Buffer): Promise<{ text: string; metadata: PDFMetadata }> {
    try {
      const data = await pdfParse(pdfBuffer, {
        max: 0, // Parse all pages
      });

      const cleanedText = this.cleanText(data.text);
      const metadata = this.analyzeDocument(cleanedText, data.numpages);

      this.logger.log(
        `PDF extracted: ${metadata.pageCount} pages, ${metadata.textLength} chars, ` +
        `bank: ${metadata.detectedBank || 'unknown'}, quality: ${metadata.quality}`
      );

      return { text: cleanedText, metadata };

    } catch (error) {
      this.logger.error('PDF extraction failed', error.message);
      throw new Error(`Failed to extract PDF: ${error.message}`);
    }
  }

  async extractTransactionSection(pdfBuffer: Buffer): Promise<string> {
    const { text, metadata } = await this.extractText(pdfBuffer);

    if (metadata.quality === 'low') {
      this.logger.warn('Low quality PDF detected, extraction may be inaccurate');
    }

    // Remove header/footer noise
    const cleaned = this.removeHeaderFooter(text);
    
    // Extract only transaction lines
    const transactionSection = this.isolateTransactions(cleaned);

    return transactionSection;
  }

  private cleanText(rawText: string): string {
    return rawText
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  private analyzeDocument(text: string, pageCount: number): PDFMetadata {
    const textLength = text.length;
    const detectedBank = this.detectBank(text);
    const detectedLanguage = this.detectLanguage(text);
    const quality = this.assessQuality(text, textLength, pageCount);

    return {
      pageCount,
      textLength,
      detectedBank,
      detectedLanguage,
      quality
    };
  }

  private detectBank(text: string): string | undefined {
    const lowerText = text.toLowerCase();

    for (const [bank, signatures] of Object.entries(this.bankSignatures)) {
      if (signatures.some(sig => lowerText.includes(sig))) {
        return bank;
      }
    }

    return undefined;
  }

  private detectLanguage(text: string): 'fr' | 'ar' | 'mixed' {
    const arabicChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
    const latinChars = (text.match(/[a-zA-Z]/g) || []).length;
    const total = arabicChars + latinChars;

    if (total === 0) return 'fr';

    const arabicRatio = arabicChars / total;

    if (arabicRatio > 0.7) return 'ar';
    if (arabicRatio > 0.1) return 'mixed';
    return 'fr';
  }

  private assessQuality(text: string, length: number, pages: number): 'high' | 'medium' | 'low' {
    const avgCharsPerPage = length / pages;

    // High quality: Good text density, clear structure
    if (avgCharsPerPage > 1000 && this.hasStructure(text)) {
      return 'high';
    }

    // Low quality: Sparse text, likely scanned/OCR issues
    if (avgCharsPerPage < 300 || this.hasOCRErrors(text)) {
      return 'low';
    }

    return 'medium';
  }

  private hasStructure(text: string): boolean {
    // Check for common bank statement structure indicators
    const indicators = [
      /date/i,
      /libellé|description/i,
      /montant|amount/i,
      /solde|balance/i,
      /\d{2}[\/\-]\d{2}[\/\-]\d{2,4}/ // Date pattern
    ];

    return indicators.filter(pattern => pattern.test(text)).length >= 3;
  }

  private hasOCRErrors(text: string): boolean {
    // Detect common OCR artifacts
    const errorPatterns = [
      /[Il1]{3,}/, // Multiple I/l/1 confusion
      /[O0]{3,}/, // Multiple O/0 confusion
      /\s[a-z]\s/g, // Isolated single letters
    ];

    return errorPatterns.some(pattern => pattern.test(text));
  }

  private removeHeaderFooter(text: string): string {
    const lines = text.split('\n');
    
    // Remove first 5 lines (usually header)
    const withoutHeader = lines.slice(5);
    
    // Remove last 3 lines (usually footer)
    const withoutFooter = withoutHeader.slice(0, -3);

    return withoutFooter.join('\n');
  }

  private isolateTransactions(text: string): string {
    const lines = text.split('\n');
    const transactionLines: string[] = [];

    // Patterns that indicate transaction lines
    const datePattern = /\d{2}[\/\-]\d{2}[\/\-]\d{2,4}/;
    const amountPattern = /[\d\s]+[.,]\d{3}/; // Tunisian format: 1 234.567

    for (const line of lines) {
      // Line must have both date and amount to be a transaction
      if (datePattern.test(line) && amountPattern.test(line)) {
        transactionLines.push(line);
      }
    }

    this.logger.log(`Isolated ${transactionLines.length} potential transaction lines`);

    return transactionLines.join('\n');
  }

  async validatePDF(pdfBuffer: Buffer): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];

    try {
      const { text, metadata } = await this.extractText(pdfBuffer);

      if (metadata.textLength < 100) {
        errors.push('PDF contains insufficient text (possible image-only PDF)');
      }

      if (metadata.quality === 'low') {
        errors.push('Low quality PDF detected, may require OCR processing');
      }

      if (!metadata.detectedBank) {
        errors.push('Could not identify bank from PDF content');
      }

      if (!this.hasStructure(text)) {
        errors.push('PDF does not appear to be a bank statement');
      }

      return {
        valid: errors.length === 0,
        errors
      };

    } catch (error) {
      return {
        valid: false,
        errors: [`PDF validation failed: ${error.message}`]
      };
    }
  }
}
