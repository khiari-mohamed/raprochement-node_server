import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

interface CompletionOptions {
  temperature?: number;
  maxTokens?: number;
  retries?: number;
  timeout?: number;
}

interface UsageMetrics {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCost: number;
}

@Injectable()
export class OpenAIService {
  private readonly logger = new Logger(OpenAIService.name);
  private client: OpenAI;
  private readonly model = 'gpt-4o-mini';
  private readonly embeddingModel = 'text-embedding-3-small';
  
  private readonly pricing = {
    'gpt-4o-mini': { input: 0.15 / 1_000_000, output: 0.60 / 1_000_000 },
    'text-embedding-3-small': { input: 0.02 / 1_000_000, output: 0 }
  };

  constructor(private configService: ConfigService) {
    const apiKey = this.configService.get<string>('OPENAI_API_KEY');
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY not configured');
    }
    
    this.client = new OpenAI({ apiKey });
    this.logger.log('OpenAI service initialized with model: ' + this.model);
  }

  async complete(
    prompt: string | { system: string; user: string },
    options: CompletionOptions = {}
  ): Promise<{ content: string; usage: UsageMetrics }> {
    const {
      temperature = 0.1,
      maxTokens = 4000,
      retries = 1,
      timeout = 300000
    } = options;

    let lastError: Error;
    
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const startTime = Date.now();
        const timerId = `openai-${Date.now()}-${Math.random()}`;
        
        // Build messages array
        const messages = typeof prompt === 'string'
          ? [{ role: 'user' as const, content: prompt }]
          : [
              { role: 'system' as const, content: prompt.system },
              { role: 'user' as const, content: prompt.user }
            ];
        
        this.logger.debug(`⏱️ Calling OpenAI (timeout: ${timeout}ms, maxTokens: ${maxTokens})...`);
        console.time(timerId);
        
        const response = await Promise.race([
          this.client.chat.completions.create({
            model: this.model,
            messages,
            temperature,
            max_tokens: maxTokens,
            response_format: { type: 'json_object' }
          }),
          this.timeoutPromise(timeout)
        ]);

        console.timeEnd(timerId);
        const duration = Date.now() - startTime;
        const usage = this.calculateUsage(response.usage);

        this.logger.log(
          `✅ OpenAI completed in ${duration}ms ($${usage.estimatedCost.toFixed(4)}, ${usage.totalTokens} tokens)`
        );

        return {
          content: response.choices[0].message.content,
          usage
        };

      } catch (error) {
        lastError = error;
        this.logger.warn(
          `⚠️ OpenAI attempt ${attempt}/${retries} failed: ${error.message}`
        );

        if (attempt < retries) {
          await this.exponentialBackoff(attempt);
        }
      }
    }

    this.logger.error(`❌ OpenAI failed after ${retries} attempts`);
    throw lastError;
  }

  async extractJSON<T = any>(prompt: string): Promise<T> {
    const { content } = await this.complete(prompt, { temperature: 0.1 });
    
    try {
      return JSON.parse(content) as T;
    } catch (error) {
      this.logger.error('Failed to parse LLM response as JSON', content);
      throw new Error('Invalid JSON response from LLM');
    }
  }

  async generateEmbedding(text: string): Promise<number[]> {
    try {
      const response = await this.client.embeddings.create({
        model: this.embeddingModel,
        input: text.substring(0, 8000), // Limit to 8K chars
      });

      return response.data[0].embedding;
    } catch (error) {
      this.logger.error('Embedding generation failed', error.message);
      throw error;
    }
  }

  async batchEmbeddings(texts: string[]): Promise<number[][]> {
    const batchSize = 100;
    const results: number[][] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      
      try {
        const response = await this.client.embeddings.create({
          model: this.embeddingModel,
          input: batch.map(t => t.substring(0, 8000)),
        });

        results.push(...response.data.map(d => d.embedding));
        
        this.logger.log(`Generated embeddings for batch ${i / batchSize + 1}`);
      } catch (error) {
        this.logger.error(`Batch embedding failed at index ${i}`, error.message);
        throw error;
      }
    }

    return results;
  }

  private calculateUsage(usage: any): UsageMetrics {
    const promptTokens = usage.prompt_tokens || 0;
    const completionTokens = usage.completion_tokens || 0;
    const totalTokens = usage.total_tokens || 0;

    const pricing = this.pricing[this.model];
    const estimatedCost = 
      (promptTokens * pricing.input) + 
      (completionTokens * pricing.output);

    return {
      promptTokens,
      completionTokens,
      totalTokens,
      estimatedCost
    };
  }

  private timeoutPromise(ms: number): Promise<never> {
    return new Promise((_, reject) => 
      setTimeout(() => reject(new Error('OpenAI request timeout')), ms)
    );
  }

  private async exponentialBackoff(attempt: number): Promise<void> {
    const delay = Math.min(1000 * Math.pow(2, attempt), 10000);
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  getUsageStats(): { model: string; pricing: any } {
    return {
      model: this.model,
      pricing: this.pricing[this.model]
    };
  }
}
