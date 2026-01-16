@echo off
echo ========================================
echo   Rapprochement Backend Startup
echo ========================================
echo.

echo [1/5] Checking environment variables...
if not exist .env (
    echo ERROR: .env file not found!
    echo Please copy .env.example to .env and configure it.
    exit /b 1
)
echo ✓ Environment file found

echo.
echo [2/5] Checking PostgreSQL...
psql -U postgres -c "SELECT 1" >nul 2>&1
if errorlevel 1 (
    echo WARNING: PostgreSQL not accessible
    echo Make sure PostgreSQL is running on localhost:5432
) else (
    echo ✓ PostgreSQL is running
)

echo.
echo [3/5] Checking Redis...
redis-cli ping >nul 2>&1
if errorlevel 1 (
    echo WARNING: Redis not accessible
    echo Make sure Redis is running on localhost:6379
    echo.
    echo To start Redis:
    echo   - Windows: redis-server
    echo   - Docker: docker run -d -p 6379:6379 redis:alpine
) else (
    echo ✓ Redis is running
)

echo.
echo [4/5] Checking Python AI Service...
curl -s http://localhost:8001/health >nul 2>&1
if errorlevel 1 (
    echo WARNING: Python AI Service not accessible
    echo Make sure Python service is running on port 8001
    echo.
    echo To start Python service:
    echo   cd ai-service
    echo   python start.py
) else (
    echo ✓ Python AI Service is running
)

echo.
echo [5/5] Starting NestJS server...
echo.
npm run start:dev
