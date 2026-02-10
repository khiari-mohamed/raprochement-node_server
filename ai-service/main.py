from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from services.intelligent_parser import IntelligentParser
from services.ai_enhancer import AIEnhancer
import os
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

app = FastAPI(title="AI Parsing Service", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ai_enhancer = AIEnhancer()
parser = IntelligentParser(ai_enhancer=ai_enhancer)

class ParseRequest(BaseModel):
    file_path: str
    file_type: str

class CompareRequest(BaseModel):
    description1: str
    description2: str

class CategorizeRequest(BaseModel):
    description: str

class AccountRequest(BaseModel):
    description: str
    amount: float

class MatchRequest(BaseModel):
    bank_description: str
    candidate_descriptions: list[str]
    amount: float
    date: str

@app.get("/")
def root():
    return {
        "service": "AI Parsing Service",
        "version": "2.0.0",
        "status": "running",
        "features": ["intelligent_parsing", "ai_enhancement", "pattern_learning"]
    }

@app.get("/health")
def health():
    return {
        "status": "healthy",
        "parser_stats": parser.get_stats(),
        "ai_metrics": ai_enhancer.get_metrics()
    }

@app.post("/parse")
async def parse_document(request: ParseRequest):
    """Parse document from file path"""
    try:
        print(f"[DEBUG] Parsing file: {request.file_path}")
        print(f"[DEBUG] File type: {request.file_type}")
        
        ext = os.path.splitext(request.file_path)[1].lower().replace('.', '')
        print(f"[DEBUG] Extension: {ext}")
        
        if not os.path.exists(request.file_path):
            print(f"[ERROR] File not found: {request.file_path}")
            raise HTTPException(status_code=404, detail=f"File not found: {request.file_path}")
        
        with open(request.file_path, 'rb') as f:
            content = f.read()
        
        print(f"[DEBUG] File size: {len(content)} bytes")
        
        result = parser.parse(content, request.file_type, ext)
        print(f"[DEBUG] Parse result: {len(result.get('transactions', result.get('entries', [])))} items")
        
        return result
    except Exception as e:
        print(f"[ERROR] Parse failed: {str(e)}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/parse/upload")
async def parse_upload(file: UploadFile = File(...), file_type: str = 'bank'):
    """Parse uploaded file"""
    try:
        content = await file.read()
        ext = os.path.splitext(file.filename)[1].lower().replace('.', '')
        
        result = parser.parse(content, file_type, ext)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/ai/compare")
async def compare_descriptions(request: CompareRequest):
    """Compare two descriptions using AI"""
    try:
        result = ai_enhancer.compare_descriptions(
            request.description1,
            request.description2
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/ai/categorize")
async def categorize_transaction(request: CategorizeRequest):
    """Categorize transaction using AI"""
    try:
        result = ai_enhancer.categorize_transaction(request.description)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/ai/suggest-account")
async def suggest_account(request: AccountRequest):
    """Suggest PCN account using AI"""
    try:
        result = ai_enhancer.suggest_account(
            request.description,
            request.amount
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/ai/match")
async def match_transactions(request: MatchRequest):
    """Match bank transaction to candidates using 4-layer AI"""
    try:
        best_index = -1
        best_score = 0
        
        for i, candidate in enumerate(request.candidate_descriptions):
            result = ai_enhancer.compare_descriptions(
                request.bank_description,
                candidate
            )
            # Handle both 'similarity' and 'score' keys
            score = result.get('similarity', result.get('score', 0))
            if score > best_score:
                best_score = score
                best_index = i
        
        if best_index >= 0 and best_score >= 0.6:
            return {
                "match_index": best_index,
                "confidence": best_score,
                "layer_used": "AI"
            }
        
        return {"match_index": -1, "confidence": 0, "layer_used": "none"}
    except Exception as e:
        print(f"[ERROR] Match failed: {str(e)}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/stats")
def get_stats():
    """Get parser and AI statistics"""
    return {
        "parser": parser.get_stats(),
        "ai": ai_enhancer.get_metrics()
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001, timeout_keep_alive=1800)
