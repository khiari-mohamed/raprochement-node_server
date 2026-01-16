# AI Parsing Microservice

Intelligent document parsing service with AI enhancement and pattern learning.

## Features

- **Multi-Format Support**: PDF, Excel, CSV
- **Intelligent Parsing**: Pattern recognition and learning
- **AI Enhancement**: Gemini/Claude for smart matching
- **Rate Limiting**: Automatic quota management
- **Pattern Learning**: Improves over time

## Quick Start

```bash
# Install dependencies
pip install -r requirements.txt

# Set environment variables
cp .env.example .env
# Add your GEMINI_API_KEY

# Run service
python main.py
```

Service runs on `http://localhost:8001`

## API Endpoints

### Document Parsing
- `POST /parse` - Parse from file path
- `POST /parse/upload` - Parse uploaded file

### AI Enhancement
- `POST /ai/compare` - Compare descriptions
- `POST /ai/categorize` - Categorize transaction
- `POST /ai/suggest-account` - Suggest PCN account

### Monitoring
- `GET /health` - Health check with metrics
- `GET /stats` - Parser and AI statistics

## Example Usage

```python
import requests

# Parse PDF
files = {'file': open('bank_statement.pdf', 'rb')}
response = requests.post(
    'http://localhost:8001/parse/upload',
    files=files,
    params={'file_type': 'bank'}
)
print(response.json())

# Compare descriptions
response = requests.post(
    'http://localhost:8001/ai/compare',
    json={
        'description1': 'VIREMENT SALAIRE',
        'description2': 'SALAIRE NOVEMBRE'
    }
)
print(response.json())  # {'score': 0.85, 'confidence': 0.9}
```

## Pattern Learning

The service learns from successful parses and improves over time:
- Stores successful patterns in `learned_patterns.pkl`
- Applies learned patterns first for faster parsing
- Records success metrics for each pattern

## AI Providers

1. **Gemini** (Primary): Fast, free tier available
2. **Claude** (Fallback): High quality, requires API key

Set API keys in `.env` file.

## Monitoring

Check service health:
```bash
curl http://localhost:8001/health
```

Returns:
- Parser statistics (patterns learned, success count)
- AI metrics (success rate, response time, fallback usage)
- Provider availability

## Performance

- Rate limiting: 8 requests/minute (Gemini free tier)
- Average response time: ~500ms
- Pattern learning: Automatic
- Fallback: Always available

## Integration

Used by NestJS server at `http://localhost:3000`:
- File upload processing
- AI-assisted matching
- Transaction categorization
