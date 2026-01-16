# Rapprochement Server (NestJS)

## Setup

1. Install dependencies:
```bash
npm install
```

2. Setup PostgreSQL database:
```bash
# Create database
createdb rapprochement_db
```

3. Setup environment:
```bash
cp .env.example .env
# Edit .env with your database credentials
```

4. Run Prisma migrations:
```bash
npm run prisma:generate
npm run prisma:migrate
```

5. Start the server:
```bash
npm run start:dev
```

Server runs on http://localhost:3000

## Architecture

- **Auth**: JWT authentication with Passport
- **Uploads**: File upload with AI parsing
- **Reconciliation**: Core matching engine
- **Validation**: Data validation pipeline
- **AI Client**: HTTP client to Python AI service

## API Endpoints

- `POST /auth/register` - Register user
- `POST /auth/login` - Login user
- `POST /uploads/bank` - Upload bank file
- `POST /uploads/accounting` - Upload accounting file
- `POST /reconciliation/start` - Start reconciliation job
- `GET /reconciliation/:jobId` - Get reconciliation results
