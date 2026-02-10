@echo off
echo Installing LLM dependencies...
cd /d "%~dp0"

npm install openai@^4.77.3 pdf-parse@^1.1.1 chromadb@^1.9.2 node-cache@^5.1.2

echo.
echo Dependencies installed successfully!
echo.
echo Next steps:
echo 1. Add OPENAI_API_KEY to your .env file
echo 2. Run: npm run start:dev
echo.
pause
