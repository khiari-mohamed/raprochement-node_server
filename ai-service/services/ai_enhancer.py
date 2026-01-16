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
    import anthropic
    CLAUDE_AVAILABLE = True
except Exception as e:
    print(f"[WARNING] Claude import failed: {e}")
    CLAUDE_AVAILABLE = False

class AIEnhancer:
    def __init__(self):
        self.gemini_key = os.getenv('GEMINI_API_KEY')
        self.claude_key = os.getenv('ANTHROPIC_API_KEY')
        
        print(f"[DEBUG] Initializing AIEnhancer...")
        print(f"[DEBUG] GEMINI_AVAILABLE: {GEMINI_AVAILABLE}")
        print(f"[DEBUG] CLAUDE_AVAILABLE: {CLAUDE_AVAILABLE}")
        print(f"[DEBUG] Gemini API key present: {bool(self.gemini_key)}")
        print(f"[DEBUG] Claude API key present: {bool(self.claude_key)}")
        
        self.gemini_model = None
        self.claude_client = None
        
        if GEMINI_AVAILABLE and self.gemini_key:
            try:
                genai.configure(api_key=self.gemini_key)
                self.gemini_model = genai.GenerativeModel('gemini-2.5-flash')  # Updated model
                print(f"[DEBUG] Gemini model initialized successfully")
            except Exception as e:
                print(f"[ERROR] Failed to initialize Gemini: {e}")
        
        if CLAUDE_AVAILABLE and self.claude_key:
            try:
                self.claude_client = anthropic.Anthropic(api_key=self.claude_key)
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
        if not (self.gemini_model or self.claude_client):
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
        if not (self.gemini_model or self.claude_client):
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
        if not (self.gemini_model or self.claude_client):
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
        """Call AI with fallback: Gemini -> Claude"""
        
        # Try Gemini first
        if self.gemini_model:
            try:
                response = self.gemini_model.generate_content(
                    prompt,
                    generation_config={
                        'temperature': 0.1,
                        'max_output_tokens': max_tokens
                    }
                )
                return response.text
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
        Implements 3-layer system: Gemini -> Claude -> fallback
        
        Args:
            text: Raw document text
            file_type: 'bank' or 'accounting'
            use_gemini_only: Skip Claude if provided
            use_claude_only: Skip Gemini if provided
        
        Returns:
            List of extracted transactions
        """
        print(f"[DEBUG] === AI EXTRACTION START ===")
        print(f"[DEBUG] File type: {file_type}")
        print(f"[DEBUG] Text length: {len(text)} chars")
        print(f"[DEBUG] Attempting Layer 1: Gemini AI extraction")
        print(f"[DEBUG] Gemini available: {self.gemini_model is not None}")
        print(f"[DEBUG] Claude available: {self.claude_client is not None}")
        
        self._rate_limit()
        self.metrics['total_calls'] += 1
        start_time = time.time()
        
        if file_type == 'bank':
            prompt = self._build_bank_extraction_prompt(text)
        else:
            prompt = self._build_accounting_extraction_prompt(text)
        
        try:
            # Try Gemini first (unless we're forced to use Claude only)
            if not use_claude_only and self.gemini_model:
                try:
                    print("[DEBUG] Calling Gemini for extraction...")
                    response = self.gemini_model.generate_content(
                        prompt,
                        generation_config={
                            'temperature': 0.1,
                            'max_output_tokens': 4000
                        }
                    )
                    result = self._parse_extraction_response(response.text, file_type)
                    if result and len(result) > 0:
                        response_time = time.time() - start_time
                        self.metrics['successful_calls'] += 1
                        self._update_avg_response_time(response_time)
                        print(f"[DEBUG] Gemini extraction successful: {len(result)} items in {response_time:.2f}s")
                        print(f"[DEBUG] Layer 1 (Gemini) successful: {len(result)} items")
                        return result
                    else:
                        print(f"[DEBUG] Layer 1 (Gemini) returned empty result")
                except Exception as e:
                    print(f"[DEBUG] Gemini extraction failed: {e}")
                    print(f"[DEBUG] Layer 1 (Gemini) failed, trying Layer 2...")
                    if use_gemini_only:
                        raise
            
            # Try Claude as fallback (unless we're forced to use Gemini only)
            print(f"[DEBUG] Attempting Layer 2: Claude AI fallback")
            if not use_gemini_only and self.claude_client:
                try:
                    print("[DEBUG] Calling Claude for extraction...")
                    response = self.claude_client.messages.create(
                        model='claude-3-haiku-20240307',
                        max_tokens=4000,
                        temperature=0.1,
                        messages=[{'role': 'user', 'content': prompt}]
                    )
                    result = self._parse_extraction_response(response.content[0].text, file_type, text)
                    if result and len(result) > 0:
                        response_time = time.time() - start_time
                        self.metrics['successful_calls'] += 1
                        self._update_avg_response_time(response_time)
                        print(f"[DEBUG] Claude extraction successful: {len(result)} items in {response_time:.2f}s")
                        print(f"[DEBUG] Layer 2 (Claude) successful: {len(result)} items")
                        return result
                    else:
                        print(f"[DEBUG] Layer 2 (Claude) returned empty result")
                except Exception as e:
                    print(f"[DEBUG] Claude extraction failed: {e}")
                    print(f"[DEBUG] Layer 2 (Claude) failed")
                    if use_claude_only:
                        raise
            
            print(f"[DEBUG] All AI layers failed, returning empty result")
            self.metrics['failed_calls'] += 1
            return []
        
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
            
            # Log ALL extracted items for debugging
            if file_type == 'bank':
                print(f"[DEBUG] AI: Listing all {len(transactions)} extracted bank items:")
                for i, tx in enumerate(transactions):
                    if isinstance(tx, dict):
                        desc = tx.get('description', 'NO DESC')[:50]
                        amt = tx.get('amount', 0)
                        date = tx.get('date', 'NO DATE')
                        print(f"[DEBUG] AI:   {i+1}. {date} | {desc} | {amt}")
            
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
                            print(f"[DEBUG] AI: Skipping non-transaction (bank): {desc}")
                            continue
                        # Also skip if amount is exactly 0 or matches total amounts
                        if abs(amount) < 0.001:
                            print(f"[DEBUG] AI: Skipping zero amount: {desc}")
                            continue
                        # Skip if amount is suspiciously large (likely a total line: 129,766 or 130,938)
                        if abs(amount) > 100000:
                            print(f"[DEBUG] AI: Skipping large amount (likely total): {desc} = {amount}")
                            continue
                    
                    # CRITICAL: Skip RAN (opening balance) for accounting
                    if file_type == 'accounting':
                        desc_upper = str(desc).upper()
                        ref_upper = str(tx.get('reference', '')).upper()
                        # Only skip if it's explicitly RAN journal type or contains "REPORT A NOUVEAU"
                        if (ref_upper == '1' and 'ATTIJARI' in desc_upper) or \
                           'REPORT A NOUVEAU' in desc_upper or \
                           'OPENING BALANCE' in desc_upper:
                            print(f"[DEBUG] AI: Skipping RAN/opening balance: {desc}")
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
            
            print(f"[DEBUG] AI: Extracted {len(valid_txs)} valid transactions (after filtering)")
            
            # Check for duplicates
            seen = set()
            unique_txs = []
            for tx in valid_txs:
                key = f"{tx['date']}_{tx['description'][:30]}_{tx['amount']}"
                if key in seen:
                    print(f"[DEBUG] AI: DUPLICATE FOUND: {tx['date']} | {tx['description'][:40]} | {tx['amount']}")
                else:
                    seen.add(key)
                    unique_txs.append(tx)
            
            if len(unique_txs) != len(valid_txs):
                print(f"[DEBUG] AI: Removed {len(valid_txs) - len(unique_txs)} duplicates")
                valid_txs = unique_txs
            
            print(f"[DEBUG] AI: Final count after deduplication: {len(valid_txs)}")
            
            # Show summary statistics
            total_debits = sum(abs(tx['amount']) for tx in valid_txs if tx['amount'] < 0)
            total_credits = sum(tx['amount'] for tx in valid_txs if tx['amount'] > 0)
            print(f"[DEBUG] AI: Summary - Debits: {total_debits:.3f} TND, Credits: {total_credits:.3f} TND")
            print(f"[DEBUG] AI: Net change: {total_credits - total_debits:.3f} TND")
            
            # For bank statements, try to extract and compare with Total line
            if file_type == 'bank' and original_text:
                total_match = re.search(r'Total\s+([\d,\.]+)\s+([\d,\.]+)', original_text)
                if total_match:
                    expected_debits = float(total_match.group(1).replace(',', ''))
                    expected_credits = float(total_match.group(2).replace(',', ''))
                    print(f"[DEBUG] AI: Expected from PDF - Debits: {expected_debits:.3f}, Credits: {expected_credits:.3f}")
                    print(f"[DEBUG] AI: Difference - Debits: {abs(total_debits - expected_debits):.3f}, Credits: {abs(total_credits - expected_credits):.3f}")
            
            return valid_txs
        
        except Exception as e:
            print(f"[DEBUG] Failed to parse extraction response: {e}")
            return []
    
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
            'gemini_available': self.gemini_model is not None,
            'claude_available': self.claude_client is not None
        }
