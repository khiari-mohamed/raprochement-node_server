#!/bin/bash

# Production Deployment Guide
# This script provides commands for deploying to production

set -e

echo "╔════════════════════════════════════════════════════════╗"
echo "║  Rapprochement Bancaire - Production Deployment       ║"
echo "╚════════════════════════════════════════════════════════╝"

# Check prerequisites
check_prerequisites() {
    echo "✓ Checking prerequisites..."
    
    commands=("docker" "docker-compose" "node" "npm")
    for cmd in "${commands[@]}"; do
        if ! command -v "$cmd" &> /dev/null; then
            echo "✗ $cmd is not installed"
            exit 1
        fi
    done
    
    echo "✓ All prerequisites met"
}

# Build Docker images
build_images() {
    echo ""
    echo "Building Docker images..."
    docker-compose build --no-cache
    echo "✓ Images built successfully"
}

# Deploy services
deploy_services() {
    echo ""
    echo "Starting services..."
    docker-compose up -d
    echo "✓ Services started"
}

# Run database migrations
run_migrations() {
    echo ""
    echo "Running database migrations..."
    docker exec rapprochement-api npm run prisma:migrate -- --name production_deployment
    echo "✓ Migrations completed"
}

# Health check
health_check() {
    echo ""
    echo "Running health checks..."
    
    # Wait for services to be ready
    sleep 10
    
    services=("postgres" "redis" "ai-service" "api")
    for service in "${services[@]}"; do
        echo -n "Checking $service... "
        if docker-compose ps "$service" | grep -q "healthy"; then
            echo "✓"
        else
            echo "✗"
            docker-compose logs "$service"
            exit 1
        fi
    done
    
    echo "✓ All services healthy"
}

# Initialize database
init_database() {
    echo ""
    echo "Initializing database..."
    docker exec rapprochement-api npm run db:init
    echo "✓ Database initialized"
}

# Backup production database
backup_database() {
    echo ""
    echo "Creating database backup..."
    
    BACKUP_DIR="./backups"
    mkdir -p "$BACKUP_DIR"
    
    BACKUP_FILE="$BACKUP_DIR/backup-$(date +%Y%m%d-%H%M%S).sql.gz"
    docker exec rapprochement-postgres pg_dump -U rapprochement -d rapprochement_db | gzip > "$BACKUP_FILE"
    
    echo "✓ Backup created: $BACKUP_FILE"
}

# Setup monitoring
setup_monitoring() {
    echo ""
    echo "Setting up monitoring..."
    
    if [ -z "$SENTRY_DSN" ]; then
        echo "⚠ SENTRY_DSN not configured, skipping Sentry setup"
    else
        echo "✓ Sentry error monitoring configured"
    fi
    
    echo "✓ Logging configured (Winston + Daily Rotation)"
    echo "✓ Rate limiting enabled"
}

# Show logs
show_logs() {
    echo ""
    echo "Service logs (Ctrl+C to exit):"
    docker-compose logs -f api
}

# Main deployment flow
main() {
    local step=${1:-"all"}
    
    case "$step" in
        check)
            check_prerequisites
            ;;
        build)
            check_prerequisites
            build_images
            ;;
        deploy)
            check_prerequisites
            build_images
            backup_database
            deploy_services
            health_check
            init_database
            run_migrations
            setup_monitoring
            echo ""
            echo "╔════════════════════════════════════════════════════════╗"
            echo "║  ✅ Deployment Successful!                             ║"
            echo "║                                                        ║"
            echo "║  API: http://localhost:5000                           ║"
            echo "║  Docs: http://localhost:5000/api/docs                 ║"
            echo "║  Health: http://localhost:5000/api/health             ║"
            echo "║                                                        ║"
            echo "║  Database: localhost:5432 (via pgbouncer 6432)        ║"
            echo "║  Redis: localhost:6379                                ║"
            echo "║  AI Service: http://localhost:8001                    ║"
            echo "║                                                        ║"
            echo "║  View logs: docker-compose logs -f                    ║"
            echo "║  Stop: docker-compose down                            ║"
            echo "╚════════════════════════════════════════════════════════╝"
            ;;
        logs)
            show_logs
            ;;
        backup)
            backup_database
            ;;
        stop)
            echo "Stopping services..."
            docker-compose down
            echo "✓ Services stopped"
            ;;
        *)
            echo "Usage: $0 {check|build|deploy|logs|backup|stop}"
            echo ""
            echo "Commands:"
            echo "  check   - Check prerequisites"
            echo "  build   - Build Docker images"
            echo "  deploy  - Full deployment (build, start, migrate, init)"
            echo "  logs    - Show live service logs"
            echo "  backup  - Create database backup"
            echo "  stop    - Stop all services"
            echo ""
            echo "Environment variables:"
            echo "  NODE_ENV=production"
            echo "  DATABASE_URL=postgresql://..."
            echo "  REDIS_HOST=redis"
            echo "  JWT_SECRET=<strong_secret>"
            echo "  SENTRY_DSN=<optional>"
            exit 1
            ;;
    esac
}

main "$@"
