from typing import Dict, Any, List

class BankExtractor:
    def extract(self, data: Dict[str, Any]) -> Dict[str, Any]:
        """Extract bank transactions with rules-first approach"""
        
        if 'raw_text' in data:
            # PDF needs AI processing
            return self._extract_from_text(data['raw_text'])
        else:
            # Already structured
            return data
    
    def _extract_from_text(self, text: str) -> Dict[str, Any]:
        """Parse bank statement text using deterministic rules"""
        import re
        transactions = []
        lines = text.split('\n')
        
        # Pattern: DD/MM/YYYY DD/MM/YYYY DESCRIPTION AMOUNT BALANCE
        pattern = r'(\d{2}/\d{2}/\d{4})\s+(\d{2}/\d{2}/\d{4})\s+(.+?)\s+([\d,\.]+)\s+([\d,\.]+)$'
        
        for line in lines:
            match = re.match(pattern, line.strip())
            if match:
                date_str = match.group(1)
                desc = match.group(3).strip()
                amount_str = match.group(4)
                
                # Convert DD/MM/YYYY to YYYY-MM-DD
                parts = date_str.split('/')
                date = f"{parts[2]}-{parts[1]}-{parts[0]}"
                amount = self._normalize_amount(amount_str)
                
                if desc and abs(amount) > 0.001:
                    transactions.append({
                        'date': date,
                        'amount': -amount,  # Debit is negative
                        'description': desc,
                        'reference': ''
                    })
                    print(f"[DEBUG] Found: date={date}, desc={desc}, amount={amount}")
        
        return {
            'transactions': transactions,
            'confidence': 0.85 if len(transactions) > 0 else 0.3,
            'source': 'rules'
        }
    
    def _normalize_amount(self, amount_str: str) -> float:
        """Normalize Tunisian amount: '8 552,130' -> 8552.13"""
        is_negative = '-' in amount_str
        amount_str = amount_str.replace('-', '').replace(' ', '').strip()
        amount_str = amount_str.replace(',', '.')
        
        try:
            value = float(amount_str)
            return -value if is_negative else value
        except:
            return 0.0
