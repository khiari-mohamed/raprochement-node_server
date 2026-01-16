"""
AI Service Startup Script
"""
import uvicorn
import os
from dotenv import load_dotenv

load_dotenv()

if __name__ == "__main__":
    port = int(os.getenv('PORT', 8001))
    
    print(f"""
╔══════════════════════════════════════════════════════════════╗
║         AI PARSING MICROSERVICE - STARTING                   ║
╚══════════════════════════════════════════════════════════════╝

🚀 Service: AI Document Parser v2.0
📍 Port: {port}
🔧 Features:
   - Intelligent PDF/Excel/CSV parsing
   - AI-enhanced matching (Gemini/Claude)
   - Pattern learning & improvement
   - Rate limiting & fallback

🌐 Endpoints:
   - POST /parse/upload - Parse documents
   - POST /ai/compare - Compare descriptions
   - GET /health - Service health
   - GET /stats - Performance metrics

Starting server...
""")
    
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=port,
        reload=True,
        log_level="info"
    )
