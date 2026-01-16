"""Quick script to count actual transactions in the bank PDF"""
import re

# Sample text from the PDF (from debug output)
pdf_text = """EXTRAIT DE COMPTE
Période du 01/01/2025 au 31/01/2025
Code client : 01569235
Nom du client : ULYCOM ADVERTISING
Solde initial (TND) : 71,920.429
Date Valeur Libellé de l'opération Débit (TND) Crédit (TND) Solde (TND)
02/01/2025 02/01/2025 COM+TVA / REM ENC 875943 2.380 71,918.049
10/01/2025 09/01/2025 REGLEMENT CHEQUE N 182137 704.000 71,214.049
10/01/2025 09/01/2025 REGLEMENT CHEQUE N 182132 484.459 70,729.590
10/01/2025 09/01/2025 REGLEMENT CHEQUE N 182139 7,125.969 63,603.621
10/01/2025 09/01/2025 OFFRE REZKI PM 23.800 63,579.821
13/01/2025 10/01/2025 REGLEMENT CHEQUE N 182140 4,562.910 59,016.911
13/01/2025 10/01/2025 REGLEMENT CHEQUE N 182138 1,000.000 58,016.911
13/01/2025 10/01/2025 REGLEMENT CHEQUE N 182141 8,700.080 49,316.831
Total 129,766.010 130,938.990
Solde (TND) au 31/01/2025 : 73,093.409"""

lines = pdf_text.split('\n')
count = 0

print("Counting transactions with date pattern DD/MM/YYYY:")
for i, line in enumerate(lines):
    # Match lines that start with a date DD/MM/YYYY
    if re.match(r'^\d{2}/\d{2}/\d{4}\s+\d{2}/\d{2}/\d{4}', line):
        # Skip if it contains "Total" or "Solde"
        if 'Total' not in line and 'Solde' not in line.split()[2:]:
            count += 1
            print(f"{count}. {line[:80]}")

print(f"\nTotal transactions found: {count}")
print("\nNote: This is a partial count from the debug output.")
print("The actual PDF has 2 pages with more transactions.")
