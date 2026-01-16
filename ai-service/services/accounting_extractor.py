from typing import Dict, Any, List
import re

class AccountingExtractor:
    def extract(self, data: Dict[str, Any]) -> Dict[str, Any]:
        """Extract accounting entries with strict validation"""
        
        if 'raw_text' in data:
            return self._extract_from_text(data['raw_text'])
        else:
            return data
    
    def _extract_from_text(self, text: str) -> Dict[str, Any]:
        """Parse Grand Livre text using deterministic rules"""
        entries = []
        lines = text.split('\n')
        
        for line in lines:
            # Format: "010825 5607 1000 MCC 3 462.900 -3 462.900"
            date_match = re.match(r'^(\d{6})', line)
            if date_match:
                date_str = date_match.group(1)
                try:
                    # Parse DDMMYY
                    day = date_str[:2]
                    month = date_str[2:4]
                    year = "20" + date_str[4:6]
                    
                    if int(month) > 12 or int(day) > 31:
                        continue
                    
                    date = f"{year}-{month}-{day}"
                    
                    # Extract amounts (with 3 decimal places)
                    rest = line[6:].strip()
                    parts = rest.split()
                    
                    if len(parts) >= 3:
                        # Skip journal code and piece number
                        desc_and_amounts = ' '.join(parts[2:])
                        
                        # Find amounts with decimal separator
                        amount_pattern = r'-?\d+[\s\.]*\d+[,\.]\d{3}'
                        amounts = re.findall(amount_pattern, desc_and_amounts)
                        
                        if len(amounts) >= 1:
                            amount = self._normalize_amount(amounts[0])
                            
                            # Description is before first amount
                            desc_end = desc_and_amounts.find(amounts[0])
                            desc = desc_and_amounts[:desc_end].strip() if desc_end > 0 else parts[2]
                            
                            if desc and abs(amount) > 0.001:
                                entries.append({
                                    'date': date,
                                    'amount': amount,
                                    'description': desc[:100],
                                    'accountCode': '',
                                    'reference': ''
                                })
                except:
                    continue
        
        return {
            'entries': entries,
            'confidence': 0.8 if len(entries) > 0 else 0.3,
            'source': 'rules'
        }
    
    def _normalize_amount(self, amount_str: str) -> float:
        """Normalize Tunisian amount"""
        is_negative = '-' in amount_str
        amount_str = amount_str.replace('-', '').replace(' ', '').strip()
        amount_str = amount_str.replace(',', '.')
        
        try:
            value = float(amount_str)
            return -value if is_negative else value
        except:
            return 0.0
