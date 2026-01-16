@echo off
echo Testing NestJS API Endpoints...
echo.

REM Test health endpoint
echo [1/3] Testing health endpoint...
curl -s http://localhost:5000/health
echo.
echo.

REM Test API health endpoint
echo [2/3] Testing API health endpoint...
curl -s http://localhost:5000/api/health
echo.
echo.

REM Test Swagger docs
echo [3/3] Testing Swagger documentation...
curl -s -o nul -w "%%{http_code}" http://localhost:5000/api/docs
echo.
echo.

echo Test complete!
echo.
echo If all tests passed, your server is running correctly.
echo Visit http://localhost:5000/api/docs for full API documentation.
pause
