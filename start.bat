@echo off
echo Starting NestJS Server...
echo.

REM Check if node_modules exists
if not exist "node_modules\" (
    echo Installing dependencies...
    call npm install
)

REM Check if .env exists
if not exist ".env" (
    echo Creating .env file...
    (
        echo DATABASE_URL=postgresql://postgres:postgres@localhost:5432/rapprochement_db
        echo JWT_SECRET=your-secret-key-change-in-production
        echo JWT_EXPIRES_IN=7d
        echo PORT=5000
        echo AI_SERVICE_URL=http://localhost:8001
    ) > .env
    echo .env file created. Please update with your credentials.
)

REM Generate Prisma client
echo Generating Prisma client...
call npx prisma generate

REM Run migrations
echo Running database migrations...
call npx prisma migrate deploy

REM Start server
echo.
echo Starting server on http://localhost:5000
echo API Documentation: http://localhost:5000/api/docs
echo.
call npm run start:dev
