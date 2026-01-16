import pandas as pd
import pdfplumber
import os
from typing import Dict, Any

class DocumentParser:
    def parse(self, file_path: str, file_type: str) -> Dict[str, Any]:
        ext = os.path.splitext(file_path)[1].lower()
        
        if ext == '.csv':
            return self._parse_csv(file_path, file_type)
        elif ext == '.pdf':
            return self._parse_pdf(file_path, file_type)
        elif ext in ['.xlsx', '.xls']:
            return self._parse_excel(file_path, file_type)
        else:
            raise ValueError(f"Unsupported file format: {ext}")
    
    def _parse_csv(self, file_path: str, file_type: str) -> Dict[str, Any]:
        # Read CSV as strings to prevent auto-conversion
        df = pd.read_csv(file_path, dtype=str)
        
        transactions = []
        for _, row in df.iterrows():
            tx = {
                'date': row.get('date', row.get('Date', '')),
                'amount': self._normalize_amount(row.get('montant', row.get('amount', '0'))),
                'description': row.get('libelle', row.get('description', '')),
                'reference': row.get('reference', ''),
            }
            if file_type == 'accounting':
                tx['accountCode'] = row.get('compte', row.get('account_code', ''))
            transactions.append(tx)
        
        return {
            'transactions' if file_type == 'bank' else 'entries': transactions,
            'confidence': 0.95,
            'source': 'csv'
        }
    
    def _parse_pdf(self, file_path: str, file_type: str) -> Dict[str, Any]:
        with pdfplumber.open(file_path) as pdf:
            text = '\n'.join([page.extract_text() or '' for page in pdf.pages])
        
        # Return raw text for AI processing
        return {
            'raw_text': text,
            'confidence': 0.5,
            'source': 'pdf',
            'needs_ai': True
        }
    
    def _parse_excel(self, file_path: str, file_type: str) -> Dict[str, Any]:
        df = pd.read_excel(file_path, dtype=str)
        
        transactions = []
        for _, row in df.iterrows():
            tx = {
                'date': row.get('date', row.get('Date', '')),
                'amount': self._normalize_amount(row.get('montant', row.get('amount', '0'))),
                'description': row.get('libelle', row.get('description', '')),
                'reference': row.get('reference', ''),
            }
            if file_type == 'accounting':
                tx['accountCode'] = row.get('compte', row.get('account_code', ''))
            transactions.append(tx)
        
        return {
            'transactions' if file_type == 'bank' else 'entries': transactions,
            'confidence': 0.9,
            'source': 'excel'
        }
    
    def _normalize_amount(self, amount_str: str) -> float:
        """Normalize Tunisian amount format: '8 552,130' -> 8552.13"""
        if not isinstance(amount_str, str):
            amount_str = str(amount_str)
        
        # Remove currency symbols and spaces
        amount_str = amount_str.replace('TND', '').replace('DT', '').replace(' ', '').strip()
        
        if not amount_str or amount_str == 'nan':
            return 0.0
        
        # Tunisian format: comma is decimal separator
        amount_str = amount_str.replace(',', '.')
        
        try:
            return float(amount_str)
        except:
            return 0.0
