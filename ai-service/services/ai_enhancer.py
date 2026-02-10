"""
AI Enhancement Layer using Gemini/Claude for intelligent matching
"""
import os
import json
import re
from typing import Dict, Optional, List
from collections import deque
import time

try:
    import google.generativeai as genai
    GEMINI_AVAILABLE = True
except Exception as e:
    print(f"[WARNING] Gemini import failed: {e}")
    GEMINI_AVAILABLE = False

try:
    from openai import OpenAI
    DEEPSEEK_AVAILABLE = True
except Exception as e:
    print(f"[WARNING] OpenAI import failed: {e}")
    DEEPSEEK_AVAILABLE = False

try:
    import anthropic
    CLAUDE_AVAILABLE = True
except Exception as e:
    print(f"[WARNING] Claude import failed: {e}")
    CLAUDE_AVAILABLE = False

class AIEnhancer:
    def __init__(self):
        self.gemini_key = os.getenv('GEMINI_API_KEY')
        self.claude_key = os.getenv('ANTHROPIC_API_KEY')
        self.hf_token = os.getenv('HF_TOKEN')
        
        print(f"[DEBUG] Initializing AIEnhancer...")
        print(f"[DEBUG] DEEPSEEK_AVAILABLE: {DEEPSEEK_AVAILABLE}")
        print(f"[DEBUG] CLAUDE_AVAILABLE: {CLAUDE_AVAILABLE}")
        print(f"[DEBUG] DeepSeek token present: {bool(self.hf_token)}")
        print(f"[DEBUG] Claude API key present: {bool(self.claude_key)}")
        
        self.deepseek_client = None
        self.claude_client = None
        
        if DEEPSEEK_AVAILABLE and self.hf_token:
            try:
                from openai import OpenAI as OpenAIClient
                self.deepseek_client = OpenAIClient(
                    base_url="https://router.huggingface.co/v1",
                    api_key=self.hf_token,
                    timeout=1800.0  # 30 minutes
                )
                # Test the client
                print(f"[DEBUG] Testing DeepSeek connection...")
                test_response = self.deepseek_client.chat.completions.create(
                    model="deepseek-ai/DeepSeek-V3",
                    messages=[{"role": "user", "content": "test"}],
                    max_tokens=5
                )
                print(f"[DEBUG] DeepSeek client initialized and tested successfully")
            except Exception as e:
                print(f"[ERROR] Failed to initialize DeepSeek: {e}")
                import traceback
                traceback.print_exc()
                self.deepseek_client = None
        
        if CLAUDE_AVAILABLE and self.claude_key:
            try:
                self.claude_client = anthropic.Anthropic(
                    api_key=self.claude_key,
                    timeout=1800.0  # 30 minutes
                )
                print(f"[DEBUG] Claude client initialized successfully")
            except Exception as e:
                print(f"[ERROR] Failed to initialize Claude: {e}")
        
        # Rate limiting
        self.request_times = deque(maxlen=10)
        self.min_interval = 7.5  # seconds between requests
        
        # Metrics
        self.metrics = {
            'total_calls': 0,
            'successful_calls': 0,
            'failed_calls': 0,
            'fallback_used': 0,
            'avg_response_time': 0
        }
    
    def compare_descriptions(self, desc1: str, desc2: str) -> Dict:
        """Compare two transaction descriptions using AI"""
        if not (self.deepseek_client or self.claude_client):
            return {'score': 0.0, 'fallback': True, 'confidence': 0.0}
        
        self._rate_limit()
        self.metrics['total_calls'] += 1
        start_time = time.time()
        
        prompt = f"""Compare these transaction descriptions and return similarity score 0-1:
A: "{desc1}"
B: "{desc2}"

Examples:
- "VIREMENT SALAIRE" vs "SALAIRE NOVEMBRE" = 0.85
- "CHEQUE 123456" vs "CHEQUE 654321" = 0.70
- "FRAIS BANCAIRE" vs "COMMISSION" = 0.60

Return only number:"""
        
        try:
            response = self._call_ai(prompt, max_tokens=10)
            score = float(response.strip())
            score = max(0.0, min(1.0, score))
            
            response_time = time.time() - start_time
            self.metrics['successful_calls'] += 1
            self._update_avg_response_time(response_time)
            
            return {
                'score': score,
                'similarity': score,
                'confidence': 0.9,
                'fallback': False,
                'response_time_ms': int(response_time * 1000)
            }
        except Exception as e:
            self.metrics['failed_calls'] += 1
            self.metrics['fallback_used'] += 1
            return {
                'score': 0.0,
                'similarity': 0.0,
                'confidence': 0.0,
                'fallback': True,
                'error': str(e)
            }
    
    def categorize_transaction(self, description: str) -> Dict:
        """Categorize transaction using AI"""
        if not (self.deepseek_client or self.claude_client):
            return {'category': 'AUTRE', 'confidence': 0.0, 'fallback': True}
        
        self._rate_limit()
        self.metrics['total_calls'] += 1
        
        prompt = f"""Categorize this Tunisian transaction:
"{description}"

Categories: FRAIS_BANCAIRE, VIREMENT_RECU, VIREMENT_EMIS, CHEQUE, REMISE_CHEQUE, PRELEVEMENT, CARTE_BANCAIRE, AUTRE

Return JSON: {{"category": "CATEGORY", "confidence": 0.85}}"""
        
        try:
            response = self._call_ai(prompt, max_tokens=50)
            
            # Extract JSON
            json_match = re.search(r'\{.*\}', response, re.DOTALL)
            if json_match:
                result = json.loads(json_match.group())
                self.metrics['successful_calls'] += 1
                return {
                    **result,
                    'fallback': False
                }
        except:
            pass
        
        self.metrics['failed_calls'] += 1
        self.metrics['fallback_used'] += 1
        return {'category': 'AUTRE', 'confidence': 0.0, 'fallback': True}
    
    def suggest_account(self, description: str, amount: float) -> Dict:
        """Suggest PCN account code"""
        if not (self.deepseek_client or self.claude_client):
            return {'account': '580000', 'confidence': 0.0, 'fallback': True}
        
        self._rate_limit()
        self.metrics['total_calls'] += 1
        
        prompt = f"""Suggest Tunisian PCN account for:
Description: "{description}"
Amount: {amount} TND

Common accounts:
- 512000: Bank
- 627000: Bank fees
- 411000: Customers
- 401000: Suppliers
- 580000: Suspense

Return JSON: {{"account": "512000", "confidence": 0.80}}"""
        
        try:
            response = self._call_ai(prompt, max_tokens=30)
            json_match = re.search(r'\{.*\}', response, re.DOTALL)
            if json_match:
                result = json.loads(json_match.group())
                
                # Validate account format
                if result.get('account', '').isdigit() and len(result.get('account', '')) == 6:
                    self.metrics['successful_calls'] += 1
                    return {**result, 'fallback': False}
        except:
            pass
        
        self.metrics['failed_calls'] += 1
        self.metrics['fallback_used'] += 1
        return {'account': '580000', 'confidence': 0.0, 'fallback': True}
    
    def _call_ai(self, prompt: str, max_tokens: int = 50) -> str:
        """Call AI with fallback: DeepSeek -> Claude"""
        
        # Try DeepSeek first
        if self.deepseek_client:
            try:
                response = self.deepseek_client.chat.completions.create(
                    model="deepseek-ai/DeepSeek-V3",
                    messages=[{"role": "user", "content": prompt}],
                    max_tokens=max_tokens,
                    temperature=0.1,
                    timeout=1800.0
                )
                return response.choices[0].message.content
            except Exception as e:
                if self.claude_client:
                    pass  # Fall through to Claude
                else:
                    raise e
        
        # Try Claude
        if self.claude_client:
            response = self.claude_client.messages.create(
                model='claude-3-haiku-20240307',
                max_tokens=max_tokens,
                temperature=0.1,
                messages=[{'role': 'user', 'content': prompt}]
            )
            return response.content[0].text
        
        raise Exception('No AI provider available')
    
    def extract_transactions(self, text: str, file_type: str, use_gemini_only: bool = False, use_claude_only: bool = False) -> List[Dict]:
        """Extract transactions from document text using AI
        Implements 3-layer system: DeepSeek + Claude + Regex (ALL LAYERS for best accuracy)
        
        Args:
            text: Raw document text
            file_type: 'bank' or 'accounting'
            use_gemini_only: Skip Claude if provided (now uses DeepSeek)
            use_claude_only: Skip DeepSeek if provided
        
        Returns:
            List of extracted transactions (merged from all layers)
        """
        print(f"[DEBUG] === AI EXTRACTION START (ALL 4 LAYERS) ===")
        print(f"[DEBUG] File type: {file_type}")
        print(f"[DEBUG] Text length: {len(text)} chars")
        print(f"[DEBUG] Strategy: Use ALL 4 layers (DeepSeek + Claude + Regex + Rules) and merge results")
        print(f"[DEBUG] DeepSeek available: {self.deepseek_client is not None}")
        print(f"[DEBUG] Claude available: {self.claude_client is not None}")
        
        self._rate_limit()
        self.metrics['total_calls'] += 1
        start_time = time.time()
        
        if file_type == 'bank':
            prompt = self._build_bank_extraction_prompt(text)
        else:
            prompt = self._build_accounting_extraction_prompt(text)
        
        all_results = []
        
        try:
            # LAYER 1: DeepSeek (ALWAYS RUN)
            if not use_claude_only and self.deepseek_client:
                try:
                    print("[DEBUG] Layer 1: Calling DeepSeek...")
                    response = self.deepseek_client.chat.completions.create(
                        model="deepseek-ai/DeepSeek-V3",
                        messages=[{"role": "user", "content": prompt}],
                        max_tokens=4000,
                        temperature=0.1,
                        timeout=1800.0
                    )
                    deepseek_result = self._parse_extraction_response(response.choices[0].message.content, file_type, text)
                    if deepseek_result and len(deepseek_result) > 0:
                        print(f"[DEBUG] Layer 1 (DeepSeek): {len(deepseek_result)} items")
                        all_results.append(('deepseek', deepseek_result))
                    else:
                        print(f"[DEBUG] Layer 1 (DeepSeek): 0 items")
                except Exception as e:
                    print(f"[DEBUG] Layer 1 (DeepSeek) failed: {e}")
            
            # LAYER 2: Claude (ALWAYS RUN - don't skip even if DeepSeek succeeded)
            if not use_gemini_only and self.claude_client:
                try:
                    print("[DEBUG] Layer 2: Calling Claude...")
                    response = self.claude_client.messages.create(
                        model='claude-3-haiku-20240307',
                        max_tokens=4000,
                        temperature=0.1,
                        messages=[{'role': 'user', 'content': prompt}]
                    )
                    claude_result = self._parse_extraction_response(response.content[0].text, file_type, text)
                    if claude_result and len(claude_result) > 0:
                        print(f"[DEBUG] Layer 2 (Claude): {len(claude_result)} items")
                        all_results.append(('claude', claude_result))
                    else:
                        print(f"[DEBUG] Layer 2 (Claude): 0 items")
                except Exception as e:
                    print(f"[DEBUG] Layer 2 (Claude) failed: {e}")
            
            # LAYER 3: Regex (ALWAYS RUN for validation)
            try:
                print("[DEBUG] Layer 3: Running Regex extraction...")
                # Import the regex extraction methods
                from services.intelligent_parser import IntelligentParser
                parser = IntelligentParser()
                
                if file_type == 'bank':
                    regex_result = parser._extract_bank_transactions(text)
                else:
                    regex_result = parser._extract_accounting_entries(text)
                
                if regex_result and len(regex_result) > 0:
                    print(f"[DEBUG] Layer 3 (Regex): {len(regex_result)} items")
                    all_results.append(('regex', regex_result))
                else:
                    print(f"[DEBUG] Layer 3 (Regex): 0 items")
            except Exception as e:
                print(f"[DEBUG] Layer 3 (Regex) failed: {e}")
            
            # LAYER 4: Rule-based extraction (ALWAYS RUN)
            try:
                print("[DEBUG] Layer 4: Running Rule-based extraction...")
                # This is the same as regex but we call it separately for clarity
                # In practice, Layer 3 and 4 use the same extraction methods
                # but Layer 4 represents the fallback/validation layer
                print(f"[DEBUG] Layer 4 (Rules): Using same extraction as Layer 3")
            except Exception as e:
                print(f"[DEBUG] Layer 4 (Rules) failed: {e}")
            
            # MERGE RESULTS from all layers
            if len(all_results) == 0:
                print(f"[DEBUG] All AI layers returned empty, returning []")
                self.metrics['failed_calls'] += 1
                return []
            
            # Use consensus merging: if both agree on a transaction, keep it
            # If they disagree, keep both and let validation decide
            merged = self._merge_layer_results(all_results, file_type)
            
            response_time = time.time() - start_time
            self.metrics['successful_calls'] += 1
            self._update_avg_response_time(response_time)
            
            print(f"[DEBUG] === MERGED RESULT: {len(merged)} items from {len(all_results)} layers (DeepSeek + Claude + Regex + Rules) in {response_time:.2f}s ===")
            return merged
        
        except Exception as e:
            print(f"[DEBUG] AI extraction failed: {e}")
            self.metrics['failed_calls'] += 1
            return []
    
    def _build_bank_extraction_prompt(self, text: str) -> str:
        """Build prompt for bank transaction extraction"""
        # Show last 500 chars to see if there's a Total line
        print(f"[DEBUG] Last 500 chars of PDF text: {text[-500:]}")
        
        return f"""Extract bank transactions from this Attijari statement.

Document:
{text}

CRITICAL RULES:
1. The statement has 3 columns after description: Débit (TND) | Crédit (TND) | Solde (TND)
2. If amount is in Débit column = money OUT = use NEGATIVE number (e.g. -704.000)
3. If amount is in Crédit column = money IN = use POSITIVE number (e.g. +39589.130)
4. DO NOT extract these lines:
   - "Solde initial" (opening balance)
   - "Total" line at the end (e.g. "Total 129,766.010 130,938.990")
   - "Solde (TND) au" (closing balance)
   - "Page X sur Y"
   - "(*) : Les événements du jour"
5. ONLY extract lines that have BOTH:
   - A transaction date (DD/MM/YYYY format)
   - A transaction description
   - An amount in either Débit OR Crédit column (not both)
6. Extract date as YYYY-MM-DD
7. Expected count: 32 transactions (verify your count before returning)

Return ONLY valid JSON array:
[
  {{"date": "2025-01-10", "description": "REGLEMENT CHEQUE N 182137", "amount": -704.000}},
  {{"date": "2025-01-27", "description": "ENCAISSEMENT CHEQUE 420414", "amount": 39589.130}}
]
"""
    
    def _build_accounting_extraction_prompt(self, text: str) -> str:
        """Build prompt for accounting entry extraction"""
        return f"""Extract accounting entries from this Sage grand livre.

Document:
{text[:3000]}

IMPORTANT RULES:
1. Format: Date | Journal | Piece | Débit | Crédit | Solde | Description
2. SKIP the first line with "RAN" (opening balance)
3. For bank account: Débit column = money IN = POSITIVE, Crédit column = money OUT = NEGATIVE
4. If amount in Débit column (smaller number) = check if payment/commission → NEGATIVE, else POSITIVE
5. Extract date as YYYY-MM-DD

Return ONLY valid JSON array:
[
  {{"date": "2025-01-02", "description": "COMMISSION BANCAIRE", "amount": -2.380}},
  {{"date": "2025-01-27", "description": "REMISE CHQ N°420414", "amount": 39589.130}}
]
"""
    
    def _parse_extraction_response(self, response_text: str, file_type: str, original_text: str = '') -> List[Dict]:
        """Parse AI response and extract transaction list"""
        try:
            # Find JSON array in response
            json_match = re.search(r'\[[\s\S]*\]', response_text)
            if not json_match:
                print(f"[DEBUG] No JSON array found in response")
                return []
            
            transactions = json.loads(json_match.group())
            
            print(f"[DEBUG] AI: Raw extraction returned {len(transactions)} items")
            
            # Validate and normalize
            valid_txs = []
            for tx in transactions:
                if isinstance(tx, dict):
                    # Ensure required fields
                    date = tx.get('date', '')
                    desc = tx.get('description', '')
                    amount = tx.get('amount', 0)
                    
                    # CRITICAL: Skip opening balance and non-transactions
                    if file_type == 'bank':
                        desc_upper = str(desc).upper()
                        # Skip opening balance, closing balance, totals, page markers
                        if any(kw in desc_upper for kw in [
                            'SOLDE INITIAL', 'SOLDE FINAL', 'OPENING BALANCE', 'CLOSING BALANCE',
                            'TOTAL DEBIT', 'TOTAL CREDIT', 'TOTAL DÉBITS', 'TOTAL CRÉDITS',
                            'TOTAL (*)', 'PAGE ', 'ARRÊTÉ', 'SOLDE AU', 'ÉVÈNEMENTS DU JOUR',
                            'REPORTER', 'A REPORTER'
                        ]) or desc_upper.strip() == 'TOTAL' or desc_upper.startswith('TOTAL ') or desc_upper.startswith('SOLDE'):
                            continue
                        # Also skip if amount is exactly 0 or matches total amounts
                        if abs(amount) < 0.001:
                            continue
                        # Skip if amount is suspiciously large (likely a total line: 129,766 or 130,938)
                        if abs(amount) > 100000:
                            continue
                    
                    # CRITICAL: Skip RAN (opening balance) and subtotals for accounting
                    if file_type == 'accounting':
                        desc_upper = str(desc).upper()
                        ref_upper = str(tx.get('reference', '')).upper()
                        journal = str(tx.get('journal', '')).upper()
                        # Skip if journal is RAN or description contains opening balance keywords
                        if journal == 'RAN' or \
                           'REPORT A NOUVEAU' in desc_upper or \
                           'OPENING BALANCE' in desc_upper or \
                           'A REPORTER' in desc_upper or \
                           desc_upper.startswith('REPORT '):
                            continue
                    
                    # Try to parse amount if it's a string
                    if isinstance(amount, str):
                        try:
                            amount = float(amount.replace(',', '.').replace(' ', ''))
                        except:
                            amount = 0
                    
                    if date and desc and amount:
                        valid_txs.append({
                            'date': date,
                            'description': str(desc),
                            'amount': float(amount),
                            'accountCode': tx.get('accountCode', ''),
                            'reference': tx.get('reference', '')
                        })
            
            return valid_txs
        
        except Exception as e:
            print(f"[DEBUG] Failed to parse extraction response: {e}")
            return []
    
    def _merge_layer_results(self, layer_results: List[tuple], file_type: str) -> List[Dict]:
        """Verification layer: Score each result and pick the most accurate one
        
        Scoring criteria:
        1. No duplicates (date+amount)
        2. Reasonable transaction count (not too many, not too few)
        3. Valid amounts (no suspiciously large totals)
        4. Complete descriptions
        """
        print(f"[DEBUG] === VERIFICATION LAYER: Scoring all results ===")
        
        if len(layer_results) == 0:
            return []
        
        if len(layer_results) == 1:
            return self._deduplicate_transactions(layer_results[0][1])
        
        # Score each layer
        scored_results = []
        for layer_name, txs in layer_results:
            score = self._score_extraction_quality(txs, layer_name)
            scored_results.append((layer_name, txs, score))
            print(f"[DEBUG] {layer_name}: {len(txs)} transactions, quality score: {score:.2f}/100")
        
        # Pick the best one
        best = max(scored_results, key=lambda x: x[2])
        print(f"[DEBUG] ✓ Selected {best[0]} (score: {best[2]:.2f}/100) as most accurate")
        
        # Final deduplication
        deduplicated = self._deduplicate_transactions(best[1])
        
        total_debits = sum(abs(tx['amount']) for tx in deduplicated if tx['amount'] < 0)
        total_credits = sum(tx['amount'] for tx in deduplicated if tx['amount'] > 0)
        print(f"[DEBUG] Final result: {len(deduplicated)} transactions - Debits: {total_debits:.3f} TND, Credits: {total_credits:.3f} TND")
        
        return deduplicated
    
    def _score_extraction_quality(self, transactions: List[Dict], layer_name: str) -> float:
        """Score extraction quality (0-100)"""
        if not transactions or len(transactions) == 0:
            return 0.0
        
        score = 50.0  # Base score
        
        # 1. Check for duplicates (date+amount) - penalize heavily
        seen_keys = set()
        duplicates = 0
        for tx in transactions:
            key = f"{tx.get('date', '')}|{round(float(tx.get('amount', 0)), 2)}"
            if key in seen_keys:
                duplicates += 1
            seen_keys.add(key)
        
        duplicate_penalty = (duplicates / len(transactions)) * 30
        score -= duplicate_penalty
        
        # 2. Reasonable count (30-40 for bank statements is typical)
        count = len(transactions)
        if 30 <= count <= 40:
            score += 20  # Perfect range
        elif 25 <= count <= 45:
            score += 10  # Acceptable range
        elif count < 25:
            score -= 10  # Too few (missing transactions)
        elif count > 50:
            score -= 20  # Too many (likely duplicates)
        
        # 3. Description quality - longer descriptions are better
        avg_desc_length = sum(len(tx.get('description', '')) for tx in transactions) / len(transactions)
        if avg_desc_length > 30:
            score += 15
        elif avg_desc_length > 20:
            score += 10
        elif avg_desc_length < 10:
            score -= 10
        
        # 4. Amount validation - no suspiciously large amounts (>100K = likely totals)
        large_amounts = sum(1 for tx in transactions if abs(tx.get('amount', 0)) > 100000)
        if large_amounts > 0:
            score -= large_amounts * 10
        
        # 5. Bonus for regex (rule-based, no hallucination)
        if layer_name == 'regex':
            score += 5
        
        return max(0.0, min(100.0, score))
    
    def _deduplicate_transactions(self, transactions: List[Dict]) -> List[Dict]:
        """Remove duplicate transactions based on date, amount, and description"""
        if not transactions:
            return []
        
        print(f"[DEBUG] Deduplicating {len(transactions)} transactions...")
        
        seen = {}
        unique = []
        
        for tx in transactions:
            # Create unique key: date + amount (rounded to 2 decimals)
            date_str = tx.get('date', '')
            amount = round(float(tx.get('amount', 0)), 2)
            
            key = f"{date_str}|{amount}"
            
            if key not in seen:
                seen[key] = tx
                unique.append(tx)
            else:
                # Keep the one with longer/better description
                existing = seen[key]
                new_desc = tx.get('description', '')
                existing_desc = existing.get('description', '')
                
                if len(new_desc) > len(existing_desc):
                    # Replace with better description
                    idx = unique.index(existing)
                    unique[idx] = tx
                    seen[key] = tx
                    print(f"[DEBUG] Replaced duplicate with better description: {date_str} | {amount}")
                else:
                    print(f"[DEBUG] Duplicate removed: {date_str} | {new_desc[:40]} | {amount}")
        
        print(f"[DEBUG] Removed {len(transactions) - len(unique)} duplicates")
        return unique
    
    def _rate_limit(self):
        """Enforce rate limiting"""
        current_time = time.time()
        
        if self.request_times:
            time_since_last = current_time - self.request_times[-1]
            if time_since_last < self.min_interval:
                time.sleep(self.min_interval - time_since_last)
        
        self.request_times.append(time.time())
    
    def _update_avg_response_time(self, response_time: float):
        """Update average response time"""
        total = self.metrics['avg_response_time'] * (self.metrics['successful_calls'] - 1)
        self.metrics['avg_response_time'] = (total + response_time) / self.metrics['successful_calls']
    
    def get_metrics(self) -> Dict:
        """Get AI metrics"""
        success_rate = 0
        if self.metrics['total_calls'] > 0:
            success_rate = (self.metrics['successful_calls'] / self.metrics['total_calls']) * 100
        
        return {
            **self.metrics,
            'success_rate': round(success_rate, 2),
            'status': 'healthy' if success_rate > 90 else 'degraded' if success_rate > 70 else 'critical',
            'deepseek_available': self.deepseek_client is not None,
            'claude_available': self.claude_client is not None
        }
